/**
 * Live Stream Controller Module.
 */

const { CustomError } = require('../libraries/custom_errors');
const ULID = require('ulid');
const { v4: uuidv4 } = require('uuid');
const axios = require('axios');
/*const {
    S3Client,
    DeleteObjectCommand,
    CreateMultipartUploadCommand,
    UploadPartCommand,
    CompleteMultipartUploadCommand
} = require('@aws-sdk/client-s3');
const { createPresignedPost } = require('@aws-sdk/s3-presigned-post');
const { getSignedUrl } = require('@aws-sdk/s3-request-presigner');
const { Kafka } = require('kafkajs');
const { generateAuthToken } = require('aws-msk-iam-sasl-signer-js');*/
const utils = require('../libraries/utils');
const live_stream_model = require('../models/live_stream');
const account_model = require('../models/account');
const video_model = require('../models/video');

// create S3 service client
/*const s3Client = new S3Client({
    region: gConfig.AWS_BUCKET_REGION, // region where the bucket reside
    credentials: {
        accessKeyId: gConfig.AWS_ACCESS_KEY_ID,
        secretAccessKey: gConfig.AWS_SECRET_ACCESS_KEY
    }
});

async function oauthBearerTokenProvider(region) {
    // Uses AWS Default Credentials Provider Chain to fetch credentials
    const authTokenResponse = await generateAuthToken({ region });
    return {
        value: authTokenResponse.token
    }
}

// create Kafka (or AWS MSK Severless) client
const kafka = new Kafka({
    clientId: 'groovvee-msk-serverless',
    brokers: gConfig.AWS_MSK_BROKERS.split(','),
    ssl: true,
    sasl: {
        mechanism: 'oauthbearer',
        oauthBearerProvider: () => oauthBearerTokenProvider('us-east-1')
    }
});*/

class Controller {
    /**
     * Create live stream.
     */
    static async createLiveStream(req, res, next) {
        try {
            // convert "me" ID to normal ID
            if (req.body.account_id) {
                req.body.account_id = utils.transformMeId(
                    req.body.account_id, 
                    req.access_token.account_id
                );
            }

            const invalid_inputs = []; // user's invalid input
            const update_attribute_names = [];
            const update_attribute_values = [];

            if (!req.body.account_id) {
                invalid_inputs.push({
                    name: 'account_id',
                    message: 'Input required'
                });

            } else if (!/^[0-9A-Za-z]{26}$/.test(req.body.account_id)) {
                invalid_inputs.push({
                    name: 'account_id',
                    message: 'Invalid account_id'
                });

            } else if (!await account_model.accountExist(req.body.account_id)) {
                invalid_inputs.push({
                    name: 'account_id',
                    message: 'Account does not exist'
                });
            }

            // add account_id
            update_attribute_names.push('account_id');
            update_attribute_values.push(req.body.account_id);

            // check if the user is allowed to stream (or go live)
            // code here

            // check if the attribute is provided
            if (req.body.title) {
                // set attribute
                update_attribute_names.push('title');
                update_attribute_values.push(req.body.title);

                // validate the video title
                if (!/[^\\x00-\\x1F\\x7F]+/.test(req.body.title)) { // accepts any character except control characters
                    invalid_inputs.push({
                        name: 'title',
                        message: 'Contains unsupported characters'
                    });

                } else if (req.body.title.length > 150) {
                    invalid_inputs.push({
                        name: 'title',
                        message: 'Maximum of 150 characters exceeded'
                    });
                }
            }

            // check if the attribute is provided
            if (req.body.description) {
                // set attribute
                update_attribute_names.push('description');
                update_attribute_values.push(req.body.description);

                // validate the video title
                if (!/[^\\x00-\\x1F\\x7F]+/.test(req.body.description)) { // accepts any character except control characters
                    invalid_inputs.push({
                        name: 'description',
                        message: 'Contains unsupported characters'
                    });

                } else if (req.body.title.length > 500) {
                    invalid_inputs.push({
                        name: 'title',
                        message: 'Maximum of 500 characters exceeded'
                    });
                }
            }

            // check if the attribute is provided
            if (req.body.category_id) {
                // set attribute
                update_attribute_names.push('category');
                update_attribute_values.push(req.body.category_id);

                // check if the video category exist
                if (!await video_model.videoCategoryExist(req.body.category_id)) {
                    invalid_inputs.push({
                        name: 'category_id',
                        message: 'Category does not exist'
                    });
                }
            }

            // check if the attribute is provided
            if (req.body.language) {
                // set attribute
                update_attribute_names.push('language');
                update_attribute_values.push(req.body.language);

                // check if the language is supported
                if (!await video_model.languageSupported(req.body.language)) {
                    invalid_inputs.push({
                        name: 'language',
                        message: 'Language not supported'
                    });
                }
            }

            // check if the attribute is provided
            if (req.body.tags) {
                // check if tags attribute is an array
                if (Array.isArray(req.body.tags)) {
                    const valid_tags = [];
                    const seen_values = new Set();
                    const max_tag_count = req.body.tags.length > 10 ? 10 : req.body.tags.length;

                    // iterate throught the tags
                    for (let i = 0; i < max_tag_count; i++) {
                        const tag = utils.titleCaseText(req.body.tags[i]);

                        // check if the tag is valid string
                        if (/^([a-z]+|[a-z]+([ ][a-z]+){1,4})$/i.test(tag)) {
                            // add only unique tag
                            if (!seen_values.has(tag)) {
                                valid_tags.push(tag);
                                seen_values.add(tag);
                            }

                        } else { // invalid tag
                            invalid_inputs.push({
                                name: 'tags',
                                message: 'Provided tag(s) is invalid'
                            });

                            // stop the iteration
                            break;
                        }
                    }

                    // set attribute
                    update_attribute_names.push('tags');
                    update_attribute_values.push(valid_tags);

                } else { // is not an array
                    invalid_inputs.push({
                        name: 'tags',
                        message: 'Provided tags must be a list'
                    });
                }
            }

            // check if there are invalid inputs
            if (invalid_inputs.length > 0) {
                throw new CustomError({
                    message: 'Invalid or missing inputs',
                    status_code: 400,
                    error_code: 1063,
                    details: {
                        fields: invalid_inputs
                    }
                });
            }

            const video_id = ULID.ulid(); // generate video ID
            const stream_key = uuidv4().replaceAll('-', ''); // generate stream key

            // add stream key
            update_attribute_names.push('stream_key');
            update_attribute_values.push(stream_key);

            // set default live stream settings
            update_attribute_names.push('live_stream_settings');
            update_attribute_values.push({
                protocol: 'SRT',
                video_codec: 'h264',
                resolution: '1920x1080',
                frame_rate: 30
            });

            // add the created time
            update_attribute_names.push('created_at');
            update_attribute_values.push(Date.now()); // milliseconds since epoch time

            // create a video
            await video_model.createVideo(
                video_id,
                update_attribute_names,
                update_attribute_values
            );

            // send response back to the client
            res.status(201);
            res.json({
                success: true,
                message: 'Created successfully',
                data: {
                    stream_id: video_id,
                    stream_key
                }
            });

        } catch (error) {
            // pass the error to next middleware
            next(error);
        }
    }

    /**
     * Update live stream configuration.
     */
    static async updateLiveStreamSettings(req, res, next) {
        try {
            // get account associated with the video
            const live_stream = await video_model.getVideoById(
                req.params.stream_id, 
                ['account_id', 'live_stream_settings']
            );

            // check if a stream exist
            if (live_stream == null) {
                throw new CustomError({
                    message: 'Stream does not exist',
                    status_code: 404,
                    error_code: 1065,
                    details: {}
                });
            }

            // user can only access their resources if the possession is "own"
            if (req.access_token.possession == 'own') {
                if (!(live_stream.account_id == req.access_token.account_id)) {
                    res.status(403);
                    res.json({
                        error: {
                            code: 1008,
                            message: 'Not authorized',
                            details: {}
                        }
                    });

                    return;
                }
            }

            // supported resolution
            const supported_resolutions = [
                '2560x1440',
                '1920x1080',
                '1280x720',
                '848x480',
                '640x360'
            ];

            const invalid_inputs = []; // user's invalid input
            const stream_settings = { fields: [], values: [] };

            // check if all the provided fields are valid
            if (req.body.protocol) {
                stream_settings.fields.push('protocol');
                stream_settings.values.push(req.body.protocol);

                // update live stream settings
                live_stream.live_stream_settings.protocol = req.body.protocol;

                // we only support SRT protocol for now
                if (!/^SRT$/i.test(req.body.streaming_protocol)) {
                    invalid_inputs.push({
                        name: 'protocol',
                        message: 'Input not supported'
                    });
                }
            }

            if (req.body.video_codec) {
                stream_settings.fields.push('video_codec');
                stream_settings.values.push(req.body.video_codec);

                // update live stream settings
                live_stream.live_stream_settings.video_codec = req.body.video_codec;

                // we only support H.264 video codec for now
                if (!/^h264$/i.test(req.body.video_codec)) {
                    invalid_inputs.push({
                        name: 'video_codec',
                        message: 'Input not supported'
                    });
                }
            }

            if (req.body.resolution) {
                stream_settings.fields.push('resolution');
                stream_settings.values.push(req.body.resolution);

                // update live stream settings
                live_stream.live_stream_settings.resolution = req.body.resolution;

                // check if the resolution is supported
                if (!supported_resolutions.includes(req.body.resolution)) {
                    invalid_inputs.push({
                        name: 'resolution',
                        message: 'Input not supported'
                    });
                }
            }

            if (req.body.frame_rate) {
                stream_settings.fields.push('frame_rate');
                stream_settings.values.push(req.body.frame_rate);

                // update live stream settings
                live_stream.live_stream_settings.frame_rate = req.body.frame_rate;

                // check if the frame rate is supported
                if (!/^30|60$/.test(req.body.frame_rate)) {
                    invalid_inputs.push({
                        name: 'frame_rate',
                        message: 'Input not supported'
                    });
                }
            }

            // check if there are invalid inputs
            if (invalid_inputs.length > 0) {
                throw new CustomError({
                    message: 'Invalid inputs',
                    status_code: 400,
                    error_code: 1063,
                    details: {
                        fields: invalid_inputs
                    }
                });
            }

            // check if the body is provided
            if (stream_settings.fields.length < 1) {
                throw new CustomError({
                    message: 'Body is empty',
                    status_code: 400,
                    error_code: 1063,
                    details: {}
                });
            }

            // update stream's attribute
            await video_model.updateVideoAttributes(
                req.params.stream_id,
                ['live_stream_settings'],
                [live_stream.live_stream_settings]
            );

            // get minimum stream bitrate
            const min_stream_bitrate = utils.streamBitrate(
                live_stream.live_stream_settings.video_codec,
                live_stream.live_stream_settings.resolution,
                live_stream.live_stream_settings.frame_rate
            );

            // send response back to the client
            res.status(200);
            res.json({
                success: true,
                message: 'Configuration applied',
                data: {
                    protocol: live_stream.live_stream_settings.protocol,
                    resolution: live_stream.live_stream_settings.resolution,
                    frame_rate: live_stream.live_stream_settings.frame_rate,
                    video_codec: live_stream.live_stream_settings.video_codec,
                    video_bitrate: min_stream_bitrate,
                    rate_control: 'CBR',
                    keyframe_interval: 2
                }
            });

        } catch (error) {
            // pass the error to next middleware
            next(error);
        }
    }

    /**
     * Get live stream settings.
     */
    static async getLiveStreamSettings(req, res, next) {
        try {
            // get account associated with the video
            const live_stream = await video_model.getVideoById(
                req.params.stream_id, 
                ['account_id', 'live_stream_settings']
            );

            // check if a stream exist
            if (live_stream == null) {
                throw new CustomError({
                    message: 'Stream does not exist',
                    status_code: 404,
                    error_code: 1065,
                    details: {}
                });
            }

            // user can only access their resources if the possession is "own"
            if (req.access_token.possession == 'own') {
                if (!(live_stream.account_id == req.access_token.account_id)) {
                    res.status(403);
                    res.json({
                        error: {
                            code: 1008,
                            message: 'Not authorized',
                            details: {}
                        }
                    });

                    return;
                }
            }

            // get minimum stream bitrate
            const min_stream_bitrate = utils.streamBitrate(
                live_stream.live_stream_settings.video_codec,
                live_stream.live_stream_settings.resolution,
                live_stream.live_stream_settings.frame_rate
            );

            // send response back to the client
            res.status(200);
            res.json({
                success: true,
                data: {
                    protocol: live_stream.live_stream_settings.protocol,
                    resolution: live_stream.live_stream_settings.resolution,
                    frame_rate: live_stream.live_stream_settings.frame_rate,
                    video_codec: live_stream.live_stream_settings.video_codec,
                    video_bitrate: min_stream_bitrate,
                    rate_control: 'CBR',
                    keyframe_interval: 2
                }
            });

        } catch (error) {
            // pass the error to next middleware
            next(error);
        }
    }

    /**
     * Get live streaming ingest endpoint.
     */
    static async getLiveStreamIngestEndpoint(req, res, next) {
        try {
            // retrieve live stream data
            let live_stream = await gRedisClient.get(`${req.params.stream_id}-endpoint`);

            // check if data exist in Redis
            if (live_stream === null) {
                // get account associated with the video
                live_stream = await video_model.getVideoById(
                    req.params.stream_id, 
                    [
                        'account_id', 
                        'live_stream_settings',
                        'stream_key'
                    ]
                );

            } else {
                live_stream = JSON.parse(live_stream);
            }

            // check if a stream exist
            if (live_stream == null) {
                throw new CustomError({
                    message: 'Stream does not exist',
                    status_code: 404,
                    error_code: 1065,
                    details: {}
                });
            }

            // user can only access their resources if the possession is "own"
            if (req.access_token.possession === 'own') {
                if (!(live_stream.account_id === req.access_token.account_id)) {
                    res.status(403);
                    res.json({
                        error: {
                            code: 1008,
                            message: 'Not authorized',
                            details: {}
                        }
                    });

                    return;
                }
            }

            // check if the endpoint has been resolved
            if (typeof live_stream.server !== 'undefined') {
                // send response back to the client
                res.status(200);
                res.json({
                    success: true,
                    data: {
                        attach_status: 'successful',
                        passphrase: live_stream.passphrase,
                        server: live_stream.server,
                        preview_url: live_stream.preview_url
                    }
                });

                return;
            }

            let connect_url;
            let connect_method = 'get';

            // check to start a streaming server
            if (typeof live_stream.server_status === 'undefined') {
                connect_url = `${gConfig.INGEST_SCHEDULER_SERVER_URL}/start-server`;
                connect_method = 'post';

            } else { // retrieve URLs when it's attached
                connect_url = `${gConfig.INGEST_SCHEDULER_SERVER_URL}/publish-endpoint?server_id=${live_stream.server_id}`;
            }

            // connect to a streaming server
            const { status, data } = await axios(
                {
                    url: connect_url,
                    method: connect_method,
                    data: {
                        stream_key: live_stream.stream_key,
                        stream_settings: {
                            resolution: live_stream.live_stream_settings.resolution
                        }
                    },
                    headers: {
                        'Content-Type': 'application/json'
                    },
                    validateStatus: function (status) {
                        return status >= 200 && status < 500; // do not throw for any status code < 500
                    }
                }
            );

            // check if the server is running
            if (status === 200 && data.server_status === 'running') {
                // generate preview URL
                const preview_url = `${gConfig.AWS_DISTRIBUTION_DOMAIN_NAME}/${req.params.stream_id}/master.m3u8`;

                // generate passphrase for SRT (secure Reliable Transport) connection
                const passphrase = utils.generatePassphrase(32);

                const listener_port = 19819;
                const url_v6 = `srt://[${data.publish_endpoint.ipv6}]:${listener_port}?mode=caller&streamid=${live_stream.stream_key}&transtype=live&latency=2000&passphrase=${passphrase}`;
                const url_v4 = `srt://${data.publish_endpoint.ipv4}:${listener_port}?mode=caller&streamid=${live_stream.stream_key}&transtype=live&latency=2000&passphrase=${passphrase}`;

                // save live stream data and settings to Redis (Set the expiration time to 15 minutes)
                await gRedisClient
                    .multi()
                    .set(
                        `${req.params.stream_id}-endpoint`, 
                        JSON.stringify({
                            account_id: live_stream.account_id,
                            passphrase: passphrase,
                            server: {
                                ipv6: data.publish_endpoint.ipv6,
                                ipv4: data.publish_endpoint.ipv4,
                                urlv6: url_v6,
                                urlv4: url_v4
                            },
                            preview_url: preview_url
                        }), 
                        { EX: 60 * 15 }
                    )
                    .set(
                        `${live_stream.stream_key}`,
                        JSON.stringify({
                            stream_id: req.params.stream_id,
                            codec: live_stream.live_stream_settings.video_codec,
                            width: live_stream.live_stream_settings.resolution.split('x')[0],
                            height: live_stream.live_stream_settings.resolution.split('x')[1],
                            frame_rate: live_stream.live_stream_settings.frame_rate,
                            passphrase: passphrase
                        }),
                        { EX: 60 * 15 }
                    )
                    .exec();

                // send response back to the client
                res.status(200);
                res.json({
                    success: true,
                    data: {
                        attach_status: 'successful',
                        passphrase: passphrase,
                        server: {
                            ipv6: data.publish_endpoint.ipv6,
                            ipv4: data.publish_endpoint.ipv4,
                            urlv6: url_v6,
                            urlv4: url_v4
                        },
                        preview_url: preview_url
                    }
                });

                return;

            } else {
                // save live stream data to Redis (Set the expiration time to 15 minutes)
                await gRedisClient.set(
                    `${req.params.stream_id}-endpoint`, 
                    JSON.stringify({
                        account_id: live_stream.account_id,
                        live_stream_settings: live_stream.live_stream_settings,
                        stream_key: live_stream.stream_key,
                        server_status: status === 200 ? data.server_status : 'starting',
                        server_id: status === 200 ? data.server_id : live_stream.server_id,
                        preview_url: null
                    }), 
                    { EX: 60 * 15 }
                );
            }

            // send response back to the client
            res.status(200);
            res.json({
                success: true,
                data: {
                    attach_status: 'in_progress',
                    passphrase: null,
                    server: null,
                    preview_url: null
                }
            });

        } catch (error) {
            // pass the error to next middleware
            next(error);
        }
    }

    static async startWatching(req, res, next) {
        try {
            const { stream_id } = req.params;
            const account_id = req.access_token.account_id; // User ID
            const client_ip_address = req.header('x-forwarded-for') || req.socket.remoteAddress;
    
            const redisKey = `live-stream-viewers-${stream_id}`;
            const viewerIdentifier = `${account_id || client_ip_address}`;
    
            // Add the viewer to the set
            const result = await gRedisClient.sadd(redisKey, viewerIdentifier);
    
            // Set an expiration time for the stream viewer set (e.g., 1 hour)
            await gRedisClient.expire(redisKey, 60 * 60);
    
            // If the viewer was added (result > 0), they are a new viewer
            if (result > 0) {
                // Push a message to Kafka (optional)
                const producer = kafka.producer();
                await producer.connect();
                await producer.send({
                    topic: 'live-stream-view-start',
                    messages: [
                        {
                            value: JSON.stringify({
                                stream_id,
                                account_id,
                                client_ip_address,
                                action: 'start',
                                current_time: Date.now(),
                            }),
                        },
                    ],
                });
                await producer.disconnect();
            }
    
            res.status(200).json({
                success: true,
                message: 'You are now watching the stream',
            });
        } catch (error) {
            next(error);
        }
    }

    
    static async stopWatching(req, res, next) {
        try {
            const { stream_id } = req.params;
            const account_id = req.access_token.account_id;
            const client_ip_address = req.header('x-forwarded-for') || req.socket.remoteAddress;
    
            const redisKey = `live-stream-viewers-${stream_id}`;
            const viewerIdentifier = `${account_id || client_ip_address}`;
    
            // Remove the viewer from the set
            const result = await gRedisClient.srem(redisKey, viewerIdentifier);
    
            // Push a message to Kafka (optional)
            if (result > 0) {
                const producer = kafka.producer();
                await producer.connect();
                await producer.send({
                    topic: 'live-stream-view-stop',
                    messages: [
                        {
                            value: JSON.stringify({
                                stream_id,
                                account_id,
                                client_ip_address,
                                action: 'stop',
                                current_time: Date.now(),
                            }),
                        },
                    ],
                });
                await producer.disconnect();
            }
    
            res.status(200).json({
                success: true,
                message: 'You have left the stream',
            });
        } catch (error) {
            next(error);
        }
    }

    static async getViewerCount(req, res, next) {
        try {
            const { stream_id } = req.params;
    
            const redisKey = `live-stream-viewers-${stream_id}`;
    
            // Get the number of unique viewers
            const viewerCount = await gRedisClient.scard(redisKey);
    
            res.status(200).json({
                success: true,
                viewerCount,
            });
        } catch (error) {
            next(error);
        }
    }

    static async sendHeartbeat(req, res, next) {
        try {
            const { stream_id } = req.params;
            const account_id = req.access_token.account_id;
            const client_ip_address = req.header('x-forwarded-for') || req.socket.remoteAddress;
    
            const redisKey = `live-stream-viewers-${stream_id}`;
            const viewerIdentifier = `${account_id || client_ip_address}`;
    
            // Refresh TTL for this viewer
            const exists = await gRedisClient.sismember(redisKey, viewerIdentifier);
            if (exists) {
                await gRedisClient.expire(redisKey, 60 * 60); // Extend by 1 hour
            }
    
            res.status(200).json({
                success: true,
                message: 'Heartbeat received',
            });
        } catch (error) {
            next(error);
        }
    }
    
    
    
    //add watching
    //add live chat
    //add likes

    /**
     * Send a chat message in a live stream
     */
    static async sendChatMessage(req, res, next) {
        try {
            const { stream_id } = req.params;
            const { message } = req.body;
            const account_id = req.access_token.account_id;

            // Check if user is banned
            const isBanned = await gRedisClient.sismember(
                `live-stream-chat-banned:${stream_id}`,
                account_id
            );
            
            if (isBanned) {
                throw new CustomError({
                    message: 'You are banned from this chat',
                    status_code: 403,
                    error_code: 1008
                });
            }

            const chatMessage = {
                id: ULID.ulid(),
                stream_id,
                account_id,
                message,
                timestamp: Date.now()
            };

            // Store in Redis for recent messages
            await gRedisClient.zadd(
                `live-stream-chat-history:${stream_id}`,
                chatMessage.timestamp,
                JSON.stringify(chatMessage)
            );

            // Broadcast via WebSocket
            const wsService = require('../services/websocket_service').getInstance();
            wsService.broadcastMessage(stream_id, chatMessage);

            res.status(201).json({
                success: true,
                data: chatMessage
            });

        } catch (error) {
            next(error);
        }
    }

    /**
     * Get recent chat messages for a live stream
     */
    static async getChatMessages(req, res, next) {
        try {
            const { stream_id } = req.params;
            const { limit = 50 } = req.query;

            // Get recent messages from Redis sorted set
            const messages = await gRedisClient.zrevrange(
                `live-stream-chat-history:${stream_id}`,
                0,
                limit - 1
            );

            const parsedMessages = messages.map(msg => JSON.parse(msg));

            res.status(200).json({
                success: true,
                data: {
                    messages: parsedMessages
                }
            });

        } catch (error) {
            next(error);
        }
    }

    /**
     * Ban user from chat
     */
    static async banUserFromChat(req, res, next) {
        try {
            const { stream_id, user_id } = req.params;
            const moderator_id = req.access_token.account_id;

            // Verify stream ownership or moderator status
            const stream = await video_model.getVideoById(stream_id, ['account_id']);
            
            if (stream.account_id !== moderator_id) {
                throw new CustomError({
                    message: 'Not authorized to moderate this chat',
                    status_code: 403,
                    error_code: 1008,
                    details: {}
                });
            }

            // Add user to banned list with expiration
            const banKey = `live-stream-chat-banned:${stream_id}`;
            await gRedisClient.sadd(banKey, user_id);
            await gRedisClient.expire(banKey, 24 * 60 * 60); // 24 hour ban by default

            res.status(200).json({
                success: true,
                message: 'User banned from chat'
            });

        } catch (error) {
            next(error);
        }
    }

    /**
     * Add like to a live stream
     */
    static async addLike(req, res, next) {
        try {
            const { stream_id } = req.params;
            const account_id = req.access_token.account_id;

            // Get stream data
            const stream = await video_model.getVideoById(
                stream_id, 
                ['account_id', 'like_count']
            );

            // Check if stream exists
            if (stream === null) {
                throw new CustomError({
                    message: 'Stream does not exist',
                    status_code: 404,
                    error_code: 1065,
                    details: {}
                });
            }

            // Check if user already liked recently (prevent duplicate likes)
            const likeKey = `stream-like:${account_id}:${stream_id}`;
            const hasLiked = await gRedisClient.get(likeKey);

            if (hasLiked) {
                throw new CustomError({
                    message: 'Already liked',
                    status_code: 409,
                    error_code: 1066,
                    details: {}
                });
            }

            // Add like to Redis with 10 minute expiration
            await gRedisClient.setex(likeKey, 600, '1');

            // Increment like count in database
            await video_model.incrementLikeCount(stream_id);

            // Get updated like count
            const newLikeCount = stream.like_count + 1;

            // Broadcast like event via WebSocket
            const wsService = require('../services/websocket_service').getInstance();
            wsService.broadcastMessage(stream_id, {
                type: 'like',
                data: {
                    stream_id,
                    like_count: newLikeCount
                }
            });

            // Send response
            res.status(200).json({
                success: true,
                data: {
                    like_count: newLikeCount
                }
            });

        } catch (error) {
            next(error);
        }
    }

    /**
     * Remove like from a live stream
     */
    static async removeLike(req, res, next) {
        try {
            const { stream_id } = req.params;
            const account_id = req.access_token.account_id;

            // Get stream data
            const stream = await video_model.getVideoById(
                stream_id, 
                ['account_id', 'like_count']
            );

            // Check if stream exists
            if (stream === null) {
                throw new CustomError({
                    message: 'Stream does not exist',
                    status_code: 404,
                    error_code: 1065,
                    details: {}
                });
            }

            // Check if like exists
            const likeKey = `stream-like:${account_id}:${stream_id}`;
            const hasLiked = await gRedisClient.get(likeKey);

            if (!hasLiked) {
                throw new CustomError({
                    message: 'Like not found',
                    status_code: 404,
                    error_code: 1065,
                    details: {}
                });
            }

            // Remove like from Redis
            await gRedisClient.del(likeKey);

            // Decrement like count in database
            await video_model.decrementLikeCount(stream_id);

            // Get updated like count
            const newLikeCount = Math.max(0, stream.like_count - 1);

            // Broadcast unlike event via WebSocket
            const wsService = require('../services/websocket_service').getInstance();
            wsService.broadcastMessage(stream_id, {
                type: 'unlike',
                data: {
                    stream_id,
                    like_count: newLikeCount
                }
            });

            // Send response
            res.status(200).json({
                success: true,
                data: {
                    like_count: newLikeCount
                }
            });

        } catch (error) {
            next(error);
        }
    }

    /**
     * Get like count for a live stream
     */
    static async getLikeCount(req, res, next) {
        try {
            const { stream_id } = req.params;
            const account_id = req.access_token.account_id;

            // Get stream data
            const stream = await video_model.getVideoById(
                stream_id, 
                ['like_count']
            );

            if (stream === null) {
                throw new CustomError({
                    message: 'Stream does not exist',
                    status_code: 404,
                    error_code: 1065,
                    details: {}
                });
            }

            // Check if user has liked
            const likeKey = `stream-like:${account_id}:${stream_id}`;
            const hasLiked = await gRedisClient.get(likeKey);

            res.status(200).json({
                success: true,
                data: {
                    like_count: stream.like_count,
                    has_liked: !!hasLiked
                }
            });

        } catch (error) {
            next(error);
        }
    }

}



// export the module
module.exports = Controller;