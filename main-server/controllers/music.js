const { CustomError } = require('../libraries/custom_errors');
const music_model = require("../models/music");
const ULID = require('ulid');
const account_model = require("../models/account");
const utils = require('../libraries/utils');
const { CreateMultipartUploadCommand, UploadPartCommand, S3Client, CompleteMultipartUploadCommand } = require('@aws-sdk/client-s3');
const { getSignedUrl } = require('@aws-sdk/s3-request-presigner');
const fsp = require('fs/promises');
const fs = require('fs')
const ffmpeg = require('fluent-ffmpeg');
const {producer} = require('../libraries/kafka');
const minioClient = require('../libraries/minio')

// const s3Client = new S3Client({
//     region: gConfig.AWS_BUCKET_REGION, // region where the bucket reside
//     credentials: {
//         accessKeyId: gConfig.AWS_ACCESS_KEY_ID,
//         secretAccessKey: gConfig.AWS_SECRET_ACCESS_KEY
//     }
// });

class Controller{
    /**
     * Get the list you can categories an audio to.
     */
    static async getAudioCategories(req, res, next) {
        try {
            console.log('Getting audio categories...')
            // default fields to retrieve
            let default_fields = [
                'category_id',
                'name',
                'created_time'
            ];

            if (req.query.fields) { // check if fields is specified
                const request_fields = req.query.fields.split(',');

                // check if fields contains unknown field
                // @ts-ignore
                if (!utils.validateAPIQueryFields(default_fields, request_fields)) {
                    throw new CustomError({
                        message: 'Unknown field(s)',
                        status_code: 400,
                        error_code: 1085,
                        details: {}
                    });
                }

                default_fields = request_fields;
            }

            // get list
            const response = await music_model.getAudioCategories(default_fields);

            // send response back to the client
            res.status(200);
            res.json({
                success: true,
                data: response
            });

        } catch (error) {
            // pass the error to next middleware
            next(error);
        }
    }

    /**
     * Create a music audio.
     */
    static async createAudio(req, res, next) {
        try {

            const fileData = req.files?.audio || []; // Ensure `req.files.audio` is always an array
            const file = Array.isArray(fileData) && fileData.length > 0 ? fileData[0] : null;

            if(!file){
                throw new CustomError({
                    message: 'Invalid file',
                    status_code: 400,
                    error_code: 1085,
                    details: {
                        name: 'Audio file',
                        message: 'Missing audio file or invalid fieldname'
                    }
                })
            }

            // convert "me" ID to normal ID
            // if (req.body.account_id) {
            //     req.body.account_id = utils.transformMeId(
            //         req.body.account_id, 
            //         req.access_token.account_id
            //     );
            // }

            const invalid_inputs = []; // user's invalid input
            const update_attribute_names = [];
            const update_attribute_values = [];

            // if (!req.body.account_id) {
            //     invalid_inputs.push({
            //         name: 'account_id',
            //         message: 'Input required'
            //     });

            // } else if (!/^[0-9A-Za-z]{26}$/.test(req.body.account_id)) {
            //     invalid_inputs.push({
            //         name: 'account_id',
            //         message: 'Invalid account_id'
            //     });

            // } else if (!await account_model.accountExist(req.body.account_id)) {
            //     invalid_inputs.push({
            //         name: 'account_id',
            //         message: 'Account does not exist'
            //     });
            // }

            // add account_id
            // update_attribute_names.push('account_id');
            // update_attribute_values.push(req.body.account_id);

            // check if the attribute is provided

            if (!req.body.title) {
                invalid_inputs.push({
                    name: 'title',
                    message: 'Input required'
                })
            };

            if (req.body.title) {
                // set attribute
                update_attribute_names.push('title');
                update_attribute_values.push(req.body.title);

                // validate the audio title
                if (!/[^\\x00-\\x1F\\x7F]+/.test(req.body.title)) { // accepts any character except control characters
                    invalid_inputs.push({
                        name: 'title',
                        message: 'Contains unsupported characters'
                    });

                } else if (req.body.title.length > 100) {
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

                // validate the audio title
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
            if (req.body.category) {
                // set attribute
                update_attribute_names.push('category');
                update_attribute_values.push(req.body.category);

                // check if the audio category exist
                if (!await music_model.audioCategoryExist(req.body.category)) {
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
                if (!await music_model.languageSupported(req.body.language)) {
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

            const MAX_FILE_SIZE = 50 * 1024 * 1024 * 1024; // 50GB
            const stats = await fsp.stat(file.path);

            if(stats.size > MAX_FILE_SIZE) { // file size must not be larger than 50GB
                invalid_inputs.push({
                    name:'file size',
                    message:'File size too large'
                })
            }

            const probeFile = (filePath) => {
                return new Promise((resolve, reject) => {
                  ffmpeg.ffprobe(filePath, (err, metadata) => {
                    if (err) return reject(err);
                    resolve(metadata);
                  });
                });
              };
              
              const metadata = await probeFile(file.path);

              const audioStream = metadata.streams.find(s => s.codec_type === 'audio');
              const videoStream = metadata.streams.find(s => s.codec_type === 'video');
              
              if (!audioStream) {
                invalid_inputs.push({ name: 'Error in file', message: 'File does not contain audio stream' });
              }
              
              if (videoStream) {
                invalid_inputs.push({ name: 'Error in file', message: 'File contains video stream, only audio files are allowed' });
              }
              
              const allowedFormats = ['mp3', 'wav', 'aac', 'ogg', 'm4a'];
              const allowedCodecs = ['aac', 'mp3', 'pcm_s16le', 'opus', 'vorbis'];
              const format = metadata.format.format_name;
              const codec = audioStream.codec_name;
              const isFormatAllowed = allowedFormats.some(f => format.includes(f));
              const isCodecAllowed = allowedCodecs.includes(codec);
              
              if (!isFormatAllowed || !isCodecAllowed) {
                invalid_inputs.push({ 
                    name: 'Audio format', 
                    message: 'Unsupported audio format or codec' 
                });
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

            // add visibility
            update_attribute_names.push('visibility');
            update_attribute_values.push('public'); // set to default //unavailable

            // add view_count
            // update_attribute_names.push('view_count');
            // update_attribute_values.push(0); // set to default

            // // add like_count
            // update_attribute_names.push('like_count');
            // update_attribute_values.push(0); // set to default

            // // add dislike_count
            // update_attribute_names.push('dislike_count');
            // update_attribute_values.push(0); // set to default

            // // add comment_count
            // update_attribute_names.push('comment_count');
            // update_attribute_values.push(0); // set to default

            // // add transcode_status
            // update_attribute_names.push('transcode_status');
            // update_attribute_values.push('none'); // set to default

            // add the created time
            update_attribute_names.push('created_at');
            update_attribute_values.push(Date.now()); // milliseconds since epoch time

            const audio_id = req.generated_uuid;
            const originalName = file.originalname;
            const filename = file.filename;
            const accountId = req.access_token.account_id;
            const bucketName = 'audios';
            const indexName = 'groovvee_audios'
            const filePath = file.path;
             // const fileStream = fs.createReadStream(filePath); // was breaking the code
            let fileStream

            if (fs.existsSync(filePath) ) {
                fileStream = fs.createReadStream(filePath); // Use the fileStream
              } 
           

            const messageData = {
                audio_id: audio_id,
                originalName: originalName,
                filename: filename,
                bucketName: bucketName,
                accountId,
                indexName,
            }

            for (const key in req.body) {
                messageData[key] = req.body[key];
                }
                
                // Add audio file details to update attributes
                update_attribute_names.push('audio_id');
                update_attribute_values.push(audio_id);
                
                update_attribute_names.push('original_name');
                update_attribute_values.push(originalName);
                
                update_attribute_names.push('filename');
                update_attribute_values.push(filename);
                
                // update_attribute_names.push('bucket_name');
                // update_attribute_values.push(bucketName);

                update_attribute_names.push('indexName');
                update_attribute_values.push(indexName);
                
                // Upload to MinIO

                // console.log(...messageData)

                // check if bucket exist
                try {
                    const bucketExists = await minioClient.bucketExists(bucketName);
                    if (!bucketExists) { //create the bucket if it doesn't exist
                      await minioClient.makeBucket(bucketName, 'us-east-1');
                    } 
                  } catch (error) {
                    console.log(error)
                    throw new CustomError({
                        message: 'There was an error uploading your audio',
                        status_code: 400,
                        error_code: 1085,
                        details: {}
                    })
                  }
                  

                const upload = await minioClient.putObject(bucketName, audio_id, fileStream);
                //  console.log("Upload to MinIO.",upload);

                if(!upload || !upload.etag){
                throw new CustomError({
                    message: 'There was an error uploading your audio',
                    status_code: 400,
                    error_code: 1085,
                    details: {}
                })
                }

                await producer.connect();

                await producer.send({
                    topic: 'audio-transcoding',
                    messages: [
                        {
                            value: JSON.stringify({messageData})
                        }
                    ]
                    }).then(response => {
                        console.log("Message successfully sent to Kafka:", response);
                    }).catch(error => {
                        console.error("Kafka message failed to send:", error);
                    });

            // send response back to the client
            res.status(201);
            res.json({
                success: true,
                message: 'Audio uploaded successfully',
                // messageData
            });

        } catch (error) {
            // pass the error to next middleware
            const fileData = req.files?.audio || []; // Ensure `req.files.video` is always an array
            const file = Array.isArray(fileData) && fileData.length > 0 ? fileData[0] : null;
            if (file) {
                // fs.unlinkSync(req.file.path);
                try {
                    await fsp.unlink(file.path);
                    console.log('File deleted!');
                    } catch (err) {
                    console.error('Failed to delete file:', err.message);
                    }
            }
            next(error);
        }
    }
    /**
     Initiate Multipart audio upload
     */

    static async initiateMultipartUpload(req, res, next) {
        try {
            console.log('Initiating multipart upload...');
            // get account associated with the music
            const music = await music_model.getAudioById(req.params.audio_id, ['account_id']);

            // check if the audio exist
            if (music === null) {
                throw new CustomError({
                    message: 'Music does not exist',
                    status_code: 404,
                    error_code: 1065,
                    details: {}
                });
            }

            // user can only access their resources if the possession is "own"
            if (req.access_token.possession === 'own') {
                if (!(music.account_id === req.access_token.account_id)) {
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

            // list of supported media types
            const supported_audio_types = [
                'audio/mpeg',  // .mp3
                'audio/wav',   // .wav
                'audio/aac',   // .aac
                'audio/ogg',   // .ogg
                'audio/mp4',   // .mp4 (audio)
              ];
          

            // audio extensions
            const audio_extensions = {
                'audio/mpeg': 'mp3',  // .mp3
                'audio/wav':"wav",   // .wav
                'audio/aac': "aac",   // .aac
                'audio/ogg': "ogg",   // .ogg
                'audio/mp4': "mp4",   // .mp4 (audio)
            };

            // convert "me" ID to normal ID
            if (req.body.account_id) {
                req.body.account_id = utils.transformMeId(
                    req.body.account_id, 
                    req.access_token.account_id
                );
            }

            // user's invalid input
            const invalid_inputs = [];

            if (!req.body.metadata) { // required
                invalid_inputs.push({
                    name: 'metadata',
                    message: 'Input required'
                });

            } else if (!req.body.metadata.type) {
                invalid_inputs.push({
                    name: 'metadata.type',
                    message: 'Input required'
                });

            } else if (!supported_audio_types.includes(req.body.metadata.type)) {
                invalid_inputs.push({
                    name: 'metadata.type',
                    message: 'Media type not supported'
                });

            } else if (!req.body.metadata.size) { // required
                invalid_inputs.push({
                    name: 'metadata.size',
                    message: 'Input required'
                });

            } else if (req.body.metadata.size > 1073741824 ) { // uploaded audio must be less than 1 GB
                invalid_inputs.push({
                    name: 'metadata.size',
                    message: 'Media file size is too large'
                });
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

            // get file extension
            const file_extension = audio_extensions[req.body.metadata.type];

            // set object name
            const object_name = `transcode-audios/${music.account_id}_${req.params.audio_id}.${file_extension}`;
            console.log(object_name);
            // calculate number of part audio can splitted into
            const max_chunk_size = 250 * 1024 * 1024; // 5 MB
            const part_count = Math.ceil(req.body.metadata.size / max_chunk_size);

            // get upload ID
            const response = await s3Client.send(new CreateMultipartUploadCommand({
                Bucket: gConfig.AWS_INPUT_BUCKET_NAME,
                Key: object_name,
                ContentType: req.body.metadata.type
            }));

            const signed_url_expiration = 60 * 60 * 24; // expire in 24 hours
            const upload_id = response.UploadId; // multipart upload ID
            const signed_urls = [];

            // generate presigned URL for each part
            for (let part_number = 1; part_number <= part_count; part_number++) {
                const command = new UploadPartCommand({
                    Bucket: gConfig.AWS_INPUT_BUCKET_NAME,
                    Key: object_name,
                    UploadId: upload_id,
                    PartNumber: part_number
                });

                const signed_url = await getSignedUrl(
                    s3Client, 
                    command, 
                    {
                        expiresIn: signed_url_expiration
                    }
                );

                // add to the list
                signed_urls.push({
                    signed_url,
                    part_number: part_number
                });
            }

            // persist object key and upload ID
            await gRedisClient.set(
                `init-audio-upload-${req.params.audio_id}`, 
                JSON.stringify({
                    Key: object_name,
                    UploadId: upload_id
                }), 
                { EX: signed_url_expiration } // set the expiration time to 24 hours
            );

            // return response to client
            res.status(200);
            res.json({
                success: true,
                data: {
                    audio_id: req.params.audio_id,
                    parts: signed_urls,
                    part_size: max_chunk_size
                }
            });

        } catch (error) {
            console.log("Error occured",error);
            // pass the error to next middleware
            next(error);
        }
    }

     /**
     * Complete multipart upload to merge the chuncks together.
     */
     static async completeMultipartUpload(req, res, next) {
        try {
            // check if audio ID is valid
            if (!/^[0-9A-Za-z]{26}$/.test(req.params.audio_id)) {
                throw new CustomError({
                    message: 'Audio ID is invalid',
                    status_code: 400,
                    error_code: 1062,
                    details: {}
                });
            }

            // check if the multipart upload has been initiated
            let init_upload = await gRedisClient.get(`init-audio-upload-${req.params.audio_id}`);

            if (init_upload === null) {
                throw new CustomError({
                    message: 'Uploaded part(s) can not be found',
                    status_code: 404,
                    error_code: 1065,
                    details: {}
                });
            }

            init_upload = JSON.parse(init_upload);

            // validate input
            const invalid_inputs = [];

            if (!req.body.uploaded_parts) { // required
                invalid_inputs.push({
                    name: 'uploaded_parts',
                    message: 'Input required'
                });

            } else if (!Array.isArray(req.body.uploaded_parts)) {
                invalid_inputs.push({
                    name: 'uploaded_parts',
                    message: 'Invalid input'
                });

            } else {
                const uploaded_parts = req.body.uploaded_parts;

                // iterate through the parts
                for (let i = 0; i < uploaded_parts.length; i++) {
                    if (!uploaded_parts[i].ETag) {
                        invalid_inputs.push({
                            name: `uploaded_parts[${i}].ETag`,
                            message: 'Input required'
                        });

                        break; // exit the loop

                    } else if (!uploaded_parts[i].PartNumber) {
                        invalid_inputs.push({
                            name: `uploaded_parts[${i}].PartNumber`,
                            message: 'Input required'
                        });

                        break; // exit the loop
                    }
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

            let error_message = null;

            try {
                const response = await s3Client.send(new CompleteMultipartUploadCommand({
                    Bucket: gConfig.AWS_INPUT_BUCKET_NAME,
                    Key: init_upload.Key,
                    UploadId: init_upload.UploadId,
                    MultipartUpload: {
                        Parts: req.body.uploaded_parts,
                    },
                }));

            } catch (error) {
                // catch any error that occurs
                if (error.name === 'NoSuchUpload') {
                    error_message = "The specified multipart upload does not exist";

                } else if (error.name === 'EntityTooSmall') {
                    error_message = "One or more parts are smaller than 5MB";

                } else if (error.name === 'InvalidPart') {
                    error_message = "Invalid part(s) detected";

                } else if (error.name === 'InvalidPartOrder') {
                  error_message = "Parts are not in ascending order by part number";

                } else if (error.name === 'InternalError') {
                  error_message = "Internal service error";

                } else if (error.name === 'ServiceUnavailable') {
                  error_message = "Service is temporarily unavailable";

                } else {
                  // generic error catch
                  error_message = "Error completing multipart upload";
                }
            }

            // check if an error occure
            if (error_message) {
                res.status(404);
                res.json({
                    success: false,
                    error: {
                        code: 1065, 
                        message: error_message,
                        details: {}
                    }
                });

                return;
            }

            // return response to client
            res.status(200);
            res.json({
                success: true,
                message: 'Multipart upload completed'
            });

        }  catch (error) {
            // pass the error to next middleware
            next(error);
        }
    }


     /**
     * Get uploaded audio transcoding status.
     */
     static async transcodeStatus(req, res, next) {
        try {
            // check if audio ID is valid
            if (!/^[0-9A-Za-z]{26}$/.test(req.params.audio_id)) {
                throw new CustomError({
                    message: 'Audio ID is invalid',
                    status_code: 400,
                    error_code: 1062,
                    details: {}
                });
            }

            // get audio transcoding status and progress
            let [transcoding_status, transcoding_progress] = await gRedisClient.multi()
                .hGetAll(`vtrans-status-${req.params.audio_id}`) // get transcoding status
                .hGetAll(`vtrans-progress-${req.params.audio_id}`) // get transcoding progress
                .exec();

            // check if data exist
            if (transcoding_status == null) {
                throw new CustomError({
                    message: 'No audio is being transcoded',
                    status_code: 404,
                    error_code: 1065,
                    details: {}
                });
            }
            console.log(transcoding_status)
            console.log(transcoding_progress)
            // progress data might not yet been set
            transcoding_progress = (transcoding_progress == null) ? '0' : transcoding_progress;

            // return response to client
            res.status(200);
            res.json({
                success: true,
                data: {
                    transcoding: {
                        status: transcoding_status,
                        progress: transcoding_progress
                    }
                }
            });

        } catch (error) {
            // pass the error to next middleware
            next(error);
        }
    }

    static async setAudioDetails(req, res, next) {
        try {
            // get account associated with the audio
            const music = await music_model.getMusicById(req.params.audio_id, ['account_id']);

            // check if the audio exist
            if (music === null) {
                throw new CustomError({
                    message: 'Audio does not exist',
                    status_code: 404,
                    error_code: 1065,
                    details: {}
                });
            }

            // user can only access their resources if the possession is "own"
            if (req.access_token.possession === 'own') {
                if (!(music.account_id === req.access_token.account_id)) {
                    throw new CustomError({
                        message: 'Not authorized',
                        status_code: 403,
                        error_code: 1008,
                        details: {}
                    });
                }
            }

            const invalid_inputs = []; // user's invalid input
            const update_attribute_values = [];
            const update_attribute_names = [];

            // check if the attribute is provided
            if (req.body.title) {
                // set attribute
                update_attribute_names.push('title');
                update_attribute_values.push(req.body.title);

                // validate the audio title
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

                // validate the audio title
                if (!/[^\\x00-\\x1F\\x7F]+/.test(req.body.description)) { // accepts any character except control characters
                    invalid_inputs.push({
                        name: 'description',
                        message: 'Contains unsupported characters'
                    });

                } else if (req.body.description.length > 500) {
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

                // check if the audio category exist
                if (!await music_model.audioCategoryExist(req.body.category_id)) {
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
                if (!await audio_model.languageSupported(req.body.language)) {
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
                    message: 'Invalid inputs',
                    status_code: 400,
                    error_code: 1063,
                    details: {
                        fields: invalid_inputs
                    }
                });
            }

            // check if the body is provided
            if (update_attribute_names.length < 1) {
                throw new CustomError({
                    message: 'Body is empty',
                    status_code: 400,
                    error_code: 1063,
                    details: {}
                });
            }

            // add the updated time
            update_attribute_names.push('updated_at');
            update_attribute_values.push(Date.now()); // milliseconds since epoch time

            // update the uploaded audio's attribute
            await music_model.updateAudioAttributes(
                req.params.audio_id,
                update_attribute_names,
                update_attribute_values
            );

            // send response back to the client
            res.status(200);
            res.json({
                success: true,
                message: 'Updated successfully',
                data: {
                    audio_id: req.params.audio_id,
                    audio
                }
            });

        } catch (error) {
            // pass the error to next middleware
            next(error);
        }
    }

    // static async getAudioById(req, res, next) {
    //     try {
    //         // default query fields
    //         let default_fields = [
    //             'account_id',
    //             'title',
    //             'description', //g
    //             'category', 
    //             'tags', //g
    //             'language', //g
    //             'stream', //g
    //             'featured_thumbnail', //g
    //             'view_count', //g
    //             'like_count', 
    //             'dislike_count',
    //             'comment_count', //g
    //             'visibility', //g
    //             'transcode_status',
    //             'created_at',
    //             'published_at', //g
    //             'updated_at' //g
    //         ];

    //         if (req.query.fields) { // check if fields is specified
    //             const request_fields = req.query.fields.split(',');

    //             // check if the fields contains unknown field
    //             if (!utils.validateAPIQueryFields(default_fields, request_fields)) {
    //                 throw new CustomError({
    //                     message: 'Unknown field(s) provided',
    //                     status_code: 400,
    //                     error_code: 1085,
    //                     details: {}
    //                 });
    //             }

    //             default_fields = request_fields;
    //         }

    //         // get uploaded audio by ID
    //         const result = await music_model.getAudioById(req.params.audio_id, default_fields);

    //         // check if audio exist
    //         if (result == null) {
    //             throw new CustomError({
    //                 message: 'Audio does not exist',
    //                 status_code: 404,
    //                 error_code: 1065,
    //                 details: {}
    //             });
    //         }

    //         // send response back to the client
    //         res.status(200);
    //         res.json({
    //             success: true,
    //             data: result
    //         });

    //     } catch (error) {
    //         console.log(error);
    //         // pass the error to next middleware
    //         next(error);
    //     }
    // }

    static async getAudioById(req, res, next){
            try{
            const {audio_id} = req.params;
           
            const invalid_inputs = [];

            if(!audio_id){ // check if id is missing
                invalid_inputs.push({
                    name:'missing audio id',
                    message:'audio_id missing in query params'
                })
            }
            if(invalid_inputs.length > 0){
                throw new CustomError({
                    message: 'Invalid Video_Id',
                    status_code: 400,
                    error_code: 1085,
                    details: {}
                })
            }

            const audio = await music_model.getAudioById({audio_id})
           
            if(!audio){
                throw new CustomError({
                    message: 'audio not found',
                    status_code: 404,
                    error_code: 1085,
                    details: {}
                })
            }
    
            const bucketName = 'audios';
            const EXPIRY_TIME = 60 * 10; // set expiry time for the presigned url
    
            
    
            // const thumbnailUrl = await minioClient.presignedUrl('GET', bucketName, `${video.video_id}/thumbnail.jpg`, EXPIRY_TIME);
            res.status(200).json({ ...audio, 
                // thumbnail_url: thumbnailUrl 
            });
    
            }catch(error){
                next(error)
            }
    }
     static async streamAudio(req, res, next) {
            try {
              const { audio_id} = req.params;
              const filePath = req.params[0]; // e.g., "480p/index.m3u8" or "segment_000.ts"
              const bucketName = 'audios';
            //   console.log(filePath)
          
              if (!audio_id || !filePath) {
                throw new CustomError({
                  message: 'Invalid stream request',
                  status_code: 400,
                  error_code: 1086,
                  details: {}
                });
              }
          
              const objectKey = `${audio_id}/${filePath}`;
            //   console.log({objectKey})
    
              try {
                // Check if the video or segment exists first
                await minioClient.statObject(bucketName, objectKey);
              } catch (err) {
                // Handle specific case where object is not found
                if (err.code === 'NoSuchKey' || err.code === 'NotFound') {
                  throw new CustomError({
                    message: 'Audio or segment not found',
                    status_code: 404,
                    error_code: 4041,
                    details: { objectKey }
                  });
                }
              
                // For all other MinIO-related issues
                console.error('Error checking object in MinIO:', err);
                throw new CustomError({
                  message: 'Error accessing audio file',
                  status_code: 500,
                  error_code: 5004,
                  details: { error: err.message }
                });
              }
          
              // Handle .m3u8 playlist files
              if (filePath.endsWith('.m3u8')) {
    
                const stream = await minioClient.getObject(bucketName, objectKey);
          
                let content = '';
                stream.on('data', chunk => {
                  content += chunk.toString();
                });
          
                stream.on('end', () => {
                  // Rewrite segment and variant paths to go through proxy
                const basePath = `/v1/music/${audio_id}/hls/`;
    
                const currentFolder = filePath.substring(0, filePath.lastIndexOf('/') + 1); // e.g., "63k/"
    
                content = content
                .replace(/([^\s"']+\.m3u8)/g, (match) => {
                    return `${basePath}${currentFolder}${match}`;
                })
                // .replace(/([^\s"']+\.ts)/g, (match) => {
                //     return `${basePath}${currentFolder}${match}`;
                // });
                .replace(/([^\s"']+\.(ts|aac|mp4))/g, match => `${basePath}${currentFolder}${match}`);
    
          
                  res.setHeader('Content-Type', 'application/vnd.apple.mpegurl');
                  res.send(content);
                });
          
                stream.on('error', err => {
                  next(err);
                });
          
              } else if (filePath.endsWith('.ts') || filePath.endsWith('.key')) {
                // Handle .ts or .key file streaming directly
                const stream = await minioClient.getObject(bucketName, objectKey);
          
                res.setHeader(
                  'Content-Type',
                  filePath.endsWith('.ts') ? 'video/MP2T' : 'application/octet-stream'
                );
          
                stream.pipe(res).on('error', next);
              } else {
                throw new CustomError({
                  message: 'Unsupported stream file type',
                  status_code: 415,
                  error_code: 1087,
                  details: { filePath }
                });
              }
            } catch (error) {
              next(error);
            }
    }

    static async publishAudios(req, res, next) {
        try {
            // get account associated with the audio
            const audio = await audio_model.getAudioById(
                req.params.audio_id, 
                [
                    'account_id',
                    'title',
                    'description',
                    'category',
                    'visibility',
                    'transcode_status'
                ]
            );

            // check if the audio exist
            if (audio == null) {
                throw new CustomError({
                    message: 'Audio does not exist',
                    status_code: 404,
                    error_code: 1065,
                    details: {}
                });
            }

            // user can only access their resources if the possession is "own"
            if (req.access_token.possession == 'own') {
                if (!(audio.account_id == req.access_token.account_id)) {
                    throw new CustomError({
                        message: 'Not authorized',
                        status_code: 403,
                        error_code: 1008,
                        details: {}
                    });
                }
            }

            // check if the audio has been published
            if (audio.visibility == 'public') {
                throw new CustomError({
                    message: 'Audio already published',
                    status_code: 409,
                    error_code: 1066,
                    details: {}
                });
            }

            // check if the uploaded audio have been processed
            if (audio.transcode_status !== 'done') {
                throw new CustomError({
                    message: "Audio's source not available",
                    status_code: 425,
                    error_code: 1068,
                    details: {}
                });
            }

            let required_attribute_provided = true;

            // check if the needed audio's attributes is provided
            if (typeof audio.title == 'undefined' || /^[ ]*$/.test(audio.title)) {
                required_attribute_provided = false;

            } else if (typeof audio.description == 'undefined' || /^[ ]*$/.test(audio.description)) {
                required_attribute_provided = false;

            } else if (typeof audio.category == 'undefined' || /^[ ]*$/.test(audio.category)) {
                required_attribute_provided = false;
            }

            if (!required_attribute_provided) {
                throw new CustomError({
                    message: "Required audio's attribute not provided",
                    status_code: 400,
                    error_code: 1064,
                    details: {}
                });
            }

            // update the visibility to publish the audio
            await music_model.updateAudioAttributes(
                req.params.audio_id,
                [
                    'visibility', 
                    'published_at'
                ],
                [
                    'public', 
                    Date.now() // milliseconds since epoch time
                ]
            );

            // send notification to subscribers
            // code here

            // send response back to the client
            res.status(200);
            res.json({
                success: true,
                data: {
                    audio_id: req.params.audio_id
                }
            });

        } catch (error) {
            // pass the error to next middleware
            next(error);
        }
    }


    static async getAudios(req, res, next) {
        try {
            let include_unpublished_audio = false; // don't show processing or unpublished audios
            let account_id = null; // account to search audios on

            // perform search only on the provided account
            if (req.query.account_id) {
                // convert "me" ID to normal ID
                req.query.account_id = utils.transformMeId(
                    req.query.account_id, 
                    req.access_token.account_id
                );

                // check if account exist
                if (!await account_model.accountExist(req.query.account_id)) {
                    throw new CustomError({
                        message: 'Provided query account_id is invalid',
                        status_code: 400,
                        error_code: 1085,
                        details: {}
                    });
                }

                // check to retrieve processing or unpublished audios
                if (req.query.account_id == req.access_token.account_id) {
                    // show processing or unpublished audios
                    include_unpublished_audio = true;
                }

                account_id = req.query.account_id;
            }

            let category = null;

            // check if the result should be filtered by category
            if (req.query.category) {
                // check if the category exist
                if (!await music_model.audioCategoryExist(req.query.category)) {
                    throw new CustomError({
                        message: 'Provided query category_id is invalid',
                        status_code: 400,
                        error_code: 1085,
                        details: {}
                    });
                }

                category = req.query.category;
            }

            let search_query = null;

            // check if search query is specified
            if (req.query.q) {
                search_query = decodeURIComponent(req.query.q);
            }

            // default query fields
            let default_fields = [
                'account_id',
                'title',
                'description',
                'category',
                'tags',
                'language',
                'stream',
                'featured_thumbnail',
                'view_count',
                'like_count',
                'dislike_count',
                'comment_count',
                'visibility',
                'transcode_status',
                'created_at',
                'published_at',
                'updated_at'
            ];

            // default pagination
            const pagination = {
                type: 'cursor', // cursor or offset
                data: null,
                limit: 100
            };

            if (req.query.fields) { // check if fields is specified
                const request_fields = req.query.fields.split(',');

                // check if the fields contains unknown field
                if (!utils.validateAPIQueryFields(default_fields, request_fields)) {
                    throw new CustomError({
                        message: 'Unknown field(s) provided',
                        status_code: 400,
                        error_code: 1085,
                        details: {}
                    });
                }

                default_fields = request_fields;
            }

            if (req.query.limit) { // check if limit is specified
                // check if limit is a valid number
                if (!(parseInt(req.query.limit) > 0)) {
                    throw new CustomError({
                        message: "Invalid limit",
                        status_code: 400,
                        error_code: 1085,
                        details: {}
                    });

                } else if (parseInt(req.query.limit) > pagination.limit) { // limit cannot be greater than default value
                    throw new CustomError({
                        message: `Limit cannot be more than ${pagination.limit}`,
                        status_code: 400,
                        error_code: 1085,
                        details: {}
                    });
                }

                pagination.limit = parseInt(req.query.limit);
            }

            // check the type of pagination
            if (req.query.next_cursor) {
                try {
                    // decode base64 data
                    const decoded_cursor = Buffer.from(req.query.next_cursor, 'base64').toString('utf8');

                    // decrypt encrypted data
                    const decrypted_cursor = utils.decrypt(JSON.parse(decoded_cursor));

                    // set the pagination data
                    pagination.data = JSON.parse(decrypted_cursor);

                } catch (error) {
                    throw new CustomError({
                        message: 'Provided query next_cursor is invalid',
                        status_code: 400,
                        error_code: 1086,
                        details: {}
                    });
                }

            } else if (req.query.offset) {
                if (!(/^\d+$/.test(req.query.offset) && parseInt(req.query.offset) > 0)) {
                    throw new CustomError({
                        message: 'Provided query offset is invalid',
                        status_code: 400,
                        error_code: 1086,
                        details: {}
                    });
                }

                // set the pagination data
                pagination.type = 'offset';
                pagination.data = parseInt(req.query.offset);
            }

            // search audios
            const results = await music_model.searchAudio(
                account_id,
                category,
                include_unpublished_audio,
                search_query,
                default_fields,
                pagination
            );

            // send response back to the client
            res.status(200);
            res.json({
                success: true,
                data: results.searches,
                metadata: {
                    pagination: {
                        next_cursor: results.next_cursor
                    },
                    limit: pagination.limit,
                    retrieved_count: results.searches.length,
                    total_count: results.total
                }
            });

        } catch (error) {
            // pass the error to next middleware
            next(error);
        }
    }

    static async addView(req, res, next) {
        try {
            // get the current view count from database
            const audio = await music_model.getAudioById(
                req.params.audio_id,
                [
                    'visibility',
                    'stream',
                    'view_count'
                ]
            );

            // check if the audio exist
            if (audio == null) {
                throw new CustomError({
                    message: 'Audio does not exist',
                    status_code: 404,
                    error_code: 1065,
                    details: {}
                });
            }

            // check if the audio is publically accessible
            if (audio.visibility !== 'public') {
                throw new CustomError({
                    message: 'Audio is not publically accessible',
                    status_code: 400,
                    error_code: 1064,
                    details: {}
                });
            }

            const account_id = req.access_token.account_id; // extract account ID
            const client_ip_address = req.header('x-forwarded-for') || req.socket.remoteAddress;
            const play_duration = parseInt(audio.stream[0].duration); // in seconds
            const current_time = Math.floor(Date.now() / 1000); // in seconds

            // get number of time a user have view an audio in 24 hours
            let [view_count, count_cooldown_time] = await gRedisClient
                .multi()
                .get(`${account_id}-${req.params.audio_id}`)
                .get(`${account_id}-${req.params.audio_id}-time`)
                .exec();

            // check if the counter is set up already
            if (view_count == null) {
                count_cooldown_time = current_time + (play_duration > 60 ? play_duration - 60 : play_duration);

                // set the expiration time to 24 hours
                await gRedisClient
                    .multi()
                    .set(`${account_id}-${req.params.audio_id}`, 1, { EX: 60 * 60 * 24 })
                    .set(`${account_id}-${req.params.audio_id}-time`, count_cooldown_time, { EX: 60 * 60 * 24 })
                    .exec();
            }

            // view count for a user should not exceed 4 in 24 hours
            if (view_count == null || (view_count < 4 && current_time > count_cooldown_time)) {
                // increment user's session counter by one
                if (view_count !== null) {
                    const temp_count_cooldown_time = current_time + (play_duration > 60 ? play_duration - 60 : play_duration);
                    const incr_cooldown_time_by = temp_count_cooldown_time - count_cooldown_time;

                    // increment view count and set the cooldown data
                    gRedisClient
                        .multi()
                        .incr(`${account_id}-${req.params.audio_id}`)
                        .incrBy(`${account_id}-${req.params.audio_id}-time`, incr_cooldown_time_by) // use this to avoid resetting the TTL
                        .exec();
                }

                // increment audio view count by one
                [view_count,] = await gRedisClient
                    .multi()
                    .incr(`view-count-${req.params.audio_id}`)
                    .expire(`view-count-${req.params.audio_id}`, 60 * 10) // update the expiration to 10 minutes
                    .exec();

                // check if audio view count should be initialise
                if (view_count == 1) { // if the value is one, it means that the view count is not yet initialised (or cached)
                    // increment view count by an amount
                    view_count = await gRedisClient.incrBy(
                        `view-count-${req.params.audio_id}`, 
                        audio.view_count
                    );
                }

                // push message to AWS MSK serverless
                const producer = kafka.producer();

                // producing
                try {
                    await producer.connect();
                    await producer.send({
                        topic: 'audio-view-count',
                        messages: [
                            {
                                value: JSON.stringify({
                                    view_id: ULID.ulid(),
                                    audio_id: req.params.audio_id,
                                    account_id,
                                    client_ip_address,
                                    audio_view_count: view_count,
                                    current_time: Date.now() // UTC time in milliseconds
                                })
                            }
                        ],
                    });

                    // disconnect
                    await producer.disconnect();

                } catch (error) {
                    // disconnect
                    await producer.disconnect();

                    throw error;
                }
            }

            // send response back to the client
            res.status(201);
            res.json({
                success: true,
                message: 'View added successfully'
            });

        } catch (error) {
            // pass the error to next middleware
            next(error);
        }
    }

    static async getViewCount(req, res, next) {
        try {
            // get audio view count
            let view_count = await gRedisClient.get(`view-count-${req.params.audio_id}`);

            // check if the count is not set
            if (view_count == null) {
                // get the current view count from database
                const audio = await music_model.getAudioById(
                    req.params.audio_id,
                    ['view_count']
                );

                // check if the audio does not exist
                if (audio == null) {
                    throw new CustomError({
                        message: 'Audio does not exist',
                        status_code: 404,
                        error_code: 1065,
                        details: {}
                    });
                }

                // set audio's view count if is not already exist
                await gRedisClient.set(
                    `view-count-${req.params.audio_id}`,
                    audio.view_count,
                    { EX: 60 * 10, NX: true }
                );

                // set current audio's view count
                view_count = audio.view_count;

            } else {
                // update the expiration to 10 minutes
                await gRedisClient.expire(`view-count-${req.params.audio_id}`, 60 * 10);
            }

            // send response back to the client
            res.status(200);
            res.json({
                success: true,
                data: {
                    view_count: parseInt(view_count)
                }
            });

        } catch (error) {
            // pass the error to next middleware
            next(error);
        }
    }

    /**
     * Create feedback for the uploaded audio.
     */
    static async createAudioFeedback(req, res, next) {
        try {
            let audio_id = req.query.id;

            // get the current feedback count from the database
            const audio = await music_model.getAudioById(
                audio_id,
                ['like_count', 'dislike_count']
            );

            // check if the audio exist
            if (audio == null) {
                throw new CustomError({
                    message: 'Audio does not exist',
                    status_code: 404,
                    error_code: 1065,
                    details: {}
                });
            }

            // user's invalid input
            const invalid_inputs = [];

            if (!req.body.type) { // required
                invalid_inputs.push({
                    name: 'type',
                    message: 'Input required'
                });
            } else if (!/^(like|dislike)$/.test(req.body.type)) {
                invalid_inputs.push({
                    name: 'type',
                    message: 'Invalid input'
                });
            }

            // check if input contains error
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

            // extract account ID
            const account_id = req.access_token.account_id;

            // check if a user have submited the same feedback recently
            let [cached_feedback,] = await gRedisClient
                .multi()
                .get(`feedback-${account_id}-${audio_id}`)
                .set(`feedback-${account_id}-${audio_id}`, req.body.type, { EX: 60 * 10 }) // expire in 10 minutes
                .exec();

            // check if the feedback match
            if (cached_feedback == req.body.type) {
                throw new CustomError({
                    message: 'Feedback already exist',
                    status_code: 409,
                    error_code: 1066,
                    details: {}
                });
            }

            let feedback = null;

            // check to fetch from the database (OpenSearch)
            if (cached_feedback == null) {
                // get user's feedback for a audio if exist
                feedback = await music_model.getUserFeedbackById(
                    utils.combineULIDs(ULID, account_id, audio_id),
                    ['like_dislike']
                );

                // check if user feedback exist
                if (feedback && (({ 'like': 1, 'dislike': 0 })[req.body.type] == feedback.like_dislike)) {
                    throw new CustomError({
                        message: 'Feedback already exist',
                        status_code: 409,
                        error_code: 1066,
                        details: {}
                    });
                }
            }

            const messages = []; // message(s) that will be sent to AWS MSK
            const unset_feedback = req.body.type == 'like' ? 'dislike' : 'like';

            // check if the user have like or dislike this audio before and decrement the count
            if (cached_feedback == unset_feedback || feedback !== null) {
                let count = parseInt(audio[`${unset_feedback}_count`] - 1);

                // check if the audio's feedback count is cached
                if (await gRedisClient.exists(`feedback-${unset_feedback}-${audio_id}`)) {
                    // decrement count by one
                    [count,] = await gRedisClient
                        .multi()
                        .decr(`feedback-${unset_feedback}-${audio_id}`)
                        .expire(`feedback-${unset_feedback}-${audio_id}`, 60 * 10) // expire in 10 minutes
                        .exec();
                    
                } else { // audio's feedback count is not cached
                    [, count] = await gRedisClient
                        .multi()
                        .set(`feedback-${unset_feedback}-${audio_id}`, count + 1, { EX: 60 * 10, NX: true })
                        .decr(`feedback-${unset_feedback}-${audio_id}`)
                        .expire(`feedback-${unset_feedback}-${audio_id}`, 60 * 10) // expire in 10 minutes
                        .exec();
                }

                // send message to decrement count
                messages.push({
                    value: JSON.stringify({
                        command: 'decrement',
                        feedback: unset_feedback,
                        audio_id: audio_id,
                        account_id,
                        feedback_count: count
                    })
                });
            }

            // increment the feedback count by one.
            let [feedback_count,] = await gRedisClient
                .multi()
                .incr(`feedback-${req.body.type}-${audio_id}`)
                .expire(`feedback-${req.body.type}-${audio_id}`, 60 * 10) // expire in 10 minutes
                .exec();

            // check if the feedback count should be initialise
            if (feedback_count == 1) {
                // increment count by an amount
                feedback_count = await gRedisClient.incrBy(
                    `feedback-${req.body.type}-${audio_id}`,
                    audio[`${req.body.type}_count`]
                );
            }

            // add feedback message
            messages.push({
                value: JSON.stringify({
                    command: 'add',
                    feedback_id: utils.combineULIDs(ULID, account_id, audio_id),
                    feedback: req.body.type,
                    audio_id: req.query.id,
                    account_id,
                    client_ip_address: req.header('x-forwarded-for') || req.socket.remoteAddress,
                    feedback_count,
                    current_time: Date.now() // UTC time in milliseconds
                })
            });

            // push message to AWS MSK serverless
            const producer = kafka.producer();

            // producing
            try {
                await producer.connect();
                await producer.send({
                    topic: 'audio-feedback-count',
                    messages: messages
                });

                // disconnect
                await producer.disconnect();

            } catch (error) {
                // disconnect
                await producer.disconnect();

                throw error;
            }

            // send response back to the client
            res.status(200);
            res.json({
                success: true,
                data: {
                    feedback_count
                }
            });

        } catch (error) {
            // pass the error to next middleware
            next(error);
        }
    }


}

module.exports = Controller;