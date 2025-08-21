/**
 * Video Controller Module.
 */

const { CustomError } = require('../libraries/custom_errors');
const ULID = require('ulid');
// const fs = require('fs');
const fs = require('fs/promises');
const ffs = require('fs')
const path = require('path')
const ffmpeg = require('fluent-ffmpeg');
const minioClient = require('../libraries/minio')
const WebSocketService = require('../services/websocket_service')
const {
    S3Client,
    DeleteObjectCommand,
    CreateMultipartUploadCommand,
    UploadPartCommand,
    CompleteMultipartUploadCommand
} = require('@aws-sdk/client-s3');
const { createPresignedPost } = require('@aws-sdk/s3-presigned-post');
const { getSignedUrl } = require('@aws-sdk/s3-request-presigner');
const { Kafka } = require('kafkajs'); // old code done by prev dev
const {producer} = require('../libraries/kafka')
const { generateAuthToken } = require('aws-msk-iam-sasl-signer-js');
const utils = require('../libraries/utils');
const video_model = require('../models/video');
const account_model = require('../models/account');
// const transcodeToHLS = require('../libraries/transcode_hls')

// create S3 service client
// const s3Client = new S3Client({
//     region: gConfig.AWS_BUCKET_REGION, // region where the bucket reside
//     credentials: {
//         accessKeyId: gConfig.AWS_ACCESS_KEY_ID,
//         secretAccessKey: gConfig.AWS_SECRET_ACCESS_KEY
//     }
// });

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
});

class Controller {
    /**
     * This is for testing purpose and not to be used for transcoding in prod.
     * The real transcoder is a micro service to be called in aws.
     */

    static async searchVideo(req, res, next) {
        try {
            const {search_query, account_id, categories, page = 1,size = 10 } = req.query;
    
            const invalid_inputs = [];
    
            const expectedCategories = [
                'people_and_blog', 'animals', 'tech', 'live', 'film', 'cars',
                'entertainment', 'sports', 'fashion', 'food', 'career'
            ];
    
            if (categories && !expectedCategories.includes(categories)) {
                invalid_inputs.push({
                    name: 'category',
                    message: 'Invalid category field'
                });
            }
    
            let validAccountId = null;
            if (account_id) {
                const exists = await account_model.accountExist(account_id);
                if (exists) {
                    validAccountId = account_id;
                } else {
                    invalid_inputs.push({
                        name: 'account_id',
                        message: 'Account does not exist'
                    });
                }
            }
    
            if (!search_query || search_query === '') {
                invalid_inputs.push({
                    name: 'search_query',
                    message: 'Expected a search input but got nothing'
                });
            }
    
            if(invalid_inputs.length > 0) {
                throw new CustomError({
                    message: 'Invalid Inputs',
                    status_code: 400,
                    error_code: 1085,
                    details: invalid_inputs
                });
            }

            const videos = await video_model.searchVideos({
                account_id,
                categories,
                search_query,
                page,
                size,
            })

            if (videos.results.length == 0){
                throw new CustomError({
                    message: 'No video found',
                    status_code: 400,
                    error_code: 1085,
                    details: {
                        name: 'Video search',
                        message: 'Could not find video that matches your search input'
                    }
                });
            }
            console.log('searching video:', videos)
    
            res.status(200).json({ videos });
    
        } catch (error) {
            next(error);
        }
    }
    

    static async ValidateShortVideo(req, res, next){
        try{
            const fileData = req.files?.short_video || []; // Ensure `req.files.video` is always an array
            const file = Array.isArray(fileData) && fileData.length > 0 ? fileData[0] : null;
            
            const MAX_FILE_SIZE = 3 * 1024 * 1024 * 1024; // 5GB
            const invalid_inputs = [];

            if(!file){
                throw new CustomError({
                    message: 'Invalid file',
                    status_code: 400,
                    error_code: 1085,
                    details: {
                        name: 'Video file',
                        message: 'Missing video file or invalid fieldname'
                    }
                });
            }

            if(!req.body.title){
                invalid_inputs.push({ //check if title is missing
                    name:'Title',
                    message:'Video title must be included'
                })
            }

            if (req.body.title) {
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

            if (req.body.description) {
                // validate the audio description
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

            if(req.body.category) {
                // check if the video category exist
                if (!await video_model.videoCategoryExist(req.body.category)) {
                    invalid_inputs.push({
                        name: 'category',
                        message: 'Category does not exist'
                    });
                }
            }

            if (req.body.language) {
                // check if the language is supported
                if (!await video_model.languageSupported(req.body.language)) {
                    invalid_inputs.push({
                        name: 'language',
                        message: 'Language not supported'
                    });
                }
            }

            const stats = await fs.stat(file.path);

            if(stats.size > MAX_FILE_SIZE) { // file size must not be larger than 50GB
                invalid_inputs.push({
                    name:'file size',
                    message:'File size too large'
                })
            }
            if(invalid_inputs.length>0){
                try {
                    await fs.unlink(file.path);
                    console.log('File deleted!');
                  } catch (err) {
                    console.error('Failed to delete file:', err.message);
                  }
                // fs.unlinkSync(file.path);
                throw new CustomError({
                    message: 'Invalid Inputs',
                    status_code: 400,
                    error_code: 1085,
                    details: invalid_inputs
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
            // console.log({metadata})
            // check short duration

            const durationInSeconds = parseFloat(metadata.format.duration); // parse to be safe
            if (durationInSeconds > 180) { // 3mins
            invalid_inputs.push({
                name: 'Video duration',
                message: 'Short video must not exceed 3 minutes (180 seconds)'
            });
            }
            
            // check if file is a video
            const videoStream = metadata.streams.find(s => s.codec_type === 'video');
            if (!videoStream) {
            invalid_inputs.push({
                name: 'Error in file',
                message: 'File does not contain video stream'
            });
            }
            // check for supported format
            const allowedFormats = ['mov', 'mp4', 'mkv', 'avi', 'webm'];
            const allowedCodecs = ['h264', 'hevc', 'vp9', 'av1'];
        
            const format = metadata.format.format_name;
            const codec = videoStream.codec_name;
        
            const isFormatAllowed = allowedFormats.some(f => format.includes(f));
            const isCodecAllowed = allowedCodecs.includes(codec);
        
            if (!isFormatAllowed || !isCodecAllowed) {
              invalid_inputs.push({
                name: 'Video format',
                message: 'Unsupported video format or codec'
              });
            }
        
            if (invalid_inputs.length > 0) {
                try {
                    await fs.unlink(file.path);
                    console.log('File deleted!!');
                  } catch (err) {
                    console.error('Failed to delete file:', err.message);
                  }
            //   fs.unlinkSync(file.path);
              throw new CustomError({
                message: 'Invalid Inputs',
                status_code: 400,
                error_code: 1085,
                details: invalid_inputs
              });
            }
        
            next(); // All checks passed
            
        }catch(error){
            const fileData = req.files?.short_video || []; // Ensure `req.files.video` is always an array
            const file = Array.isArray(fileData) && fileData.length > 0 ? fileData[0] : null;
            if (file) {
                // fs.unlinkSync(req.file.path);
                try {
                    await fs.unlink(file.path);
                    console.log('File deleted!');
                  } catch (err) {
                    console.error('Failed to delete file:', err.message);
                  }
            }
            next(error)
        }
    }
    
    static async ValidateVideo(req, res, next){
        try{
            const invalid_inputs = [];

            const fileData = req.files?.video || []; // Ensure `req.files.video` is always an array
            const file = Array.isArray(fileData) && fileData.length > 0 ? fileData[0] : null;

            if (!file) {
                throw new CustomError({
                    message: 'Invalid file',
                    status_code: 400,
                    error_code: 1085,
                    details: {
                        name: 'Video file',
                        message: 'Missing video file or invalid fieldname'
                    }
                });
            }
            
            const MAX_FILE_SIZE = 50 * 1024 * 1024 * 1024; // 50GB
            
            if(!file){
                invalid_inputs.push({ //check if file is missing in the req
                    name:'Video file.',
                    message:'Missing video file',
                })
            }

            if(!req.body.title){
                invalid_inputs.push({ //check if title is missing
                    name:'Title',
                    message:'Video title must be included'
                })
            }

            if (req.body.title) {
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

            if (req.body.description) {
                // validate the audio description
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

            if (req.body.category) {
                // check if the video category exist
                if (!await video_model.videoCategoryExist(req.body.category)) {
                    invalid_inputs.push({
                        name: 'category',
                        message: 'Category does not exist'
                    });
                }
            }

            if (req.body.language) {
                // check if the language is supported
                if (!await video_model.languageSupported(req.body.language)) {
                    invalid_inputs.push({
                        name: 'language',
                        message: 'Language not supported'
                    });
                }
            }

            // const stats = fs.statSync(file.path);
            const stats = await fs.stat(file.path);


            if(stats.size > MAX_FILE_SIZE) { // file size must not be larger than 50GB
                invalid_inputs.push({
                    name:'file size',
                    message:'File size too large'
                })
            }
            if(invalid_inputs.length>0){
                try {
                    await fs.unlink(file.path);
                    console.log('File deleted!');
                  } catch (err) {
                    console.error('Failed to delete file:', err.message);
                  }
                // fs.unlinkSync(file.path);
                throw new CustomError({
                    message: 'Invalid Inputs',
                    status_code: 400,
                    error_code: 1085,
                    details: invalid_inputs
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
            
            const videoStream = metadata.streams.find(s => s.codec_type === 'video');
            if (!videoStream) {
            invalid_inputs.push({
                name: 'Error in file',
                message: 'File does not contain video stream'
            });
            }

            const allowedFormats = ['mov', 'mp4', 'mkv', 'avi', 'webm'];
            const allowedCodecs = ['h264', 'hevc', 'vp9', 'av1'];
        
            const format = metadata.format.format_name;
            const codec = videoStream.codec_name;
        
            const isFormatAllowed = allowedFormats.some(f => format.includes(f));
            const isCodecAllowed = allowedCodecs.includes(codec);
        
            if (!isFormatAllowed || !isCodecAllowed) {
              invalid_inputs.push({
                name: 'Video format',
                message: 'Unsupported video format or codec'
              });
            }
        
            if (invalid_inputs.length > 0) {
                try {
                    await fs.unlink(file.path);
                    console.log('File deleted!');
                  } catch (err) {
                    console.error('Failed to delete file:', err.message);
                  }
            //   fs.unlinkSync(file.path);
              throw new CustomError({
                message: 'Invalid Inputs',
                status_code: 400,
                error_code: 1085,
                details: invalid_inputs
              });
            }
        
            next(); // All checks passed
            
        }catch(error){
            const fileData = req.files?.video || []; // Ensure `req.files.video` is always an array
            const file = Array.isArray(fileData) && fileData.length > 0 ? fileData[0] : null;
            if (file) {
                // fs.unlinkSync(req.file.path);
                try {
                    await fs.unlink(file.path);
                    console.log('File deleted!');
                  } catch (err) {
                    console.error('Failed to delete file:', err.message);
                  }
            }
            next(error)
        }
    }

    static async uploadShortVideo(req, res, next) {
        try {
            const fileData = req.files?.short_video || []; // Ensure `req.files.video` is always an array
            const file = Array.isArray(fileData) && fileData.length > 0 ? fileData[0] : null;

            if (!file) {
                throw new CustomError({
                    message: 'Invalid file',
                    status_code: 400,
                    error_code: 1085,
                    details: {
                        name: 'Video file',
                        message: 'Missing video file or invalid fieldname'
                    }
                });
            }

            const video_id = req.generated_uuid;
            const originalName = file.originalname;
            const filename = file.filename;
            const accountId = req.access_token.account_id;
            // const size = file.size;
            const filePath = file.path;
            // const fileStream = ffs.createReadStream(filePath);
            const bucketName = 'short-videos'; //minio bucket
            const indexName = 'groovvee_short_videos' // openseacrh index

            let fileStream
            
            if (ffs.existsSync(filePath) ) {
                fileStream = ffs.createReadStream(filePath); // Use the fileStream
                }

            try {
                const bucketExists = await minioClient.bucketExists(bucketName);
                if (!bucketExists) { //create the bucket if it doesn't exist
                  await minioClient.makeBucket(bucketName, 'us-east-1');
                } 
              } catch (error) {
                throw new CustomError({
                    message: 'There was an error uploading your video',
                    status_code: 400,
                    error_code: 1085,
                    details: {}
                })
              }

            // Upload to MinIO
            const upload = await minioClient.putObject(bucketName, video_id, fileStream);
            //  console.log("Upload to MinIO.",upload);

             if(!upload || !upload.etag){
                throw new CustomError({
                    message: 'There was an error uploading your video',
                    status_code: 400,
                    error_code: 1085,
                    details: {}
                })
             } 

             const messageData = {
                ...req.body,
                video_id,
                originalName,
                filename,
                bucketName,
                indexName,
                accountId
             }

             // open kafka connection to send message 
                await producer.connect();

                await producer.send({
                    topic: 'video-transcoding',
                    messages: [
                        {
                            value: JSON.stringify({ messageData })
                        }
                    ]
                }).then(response => {
                    console.log("Message successfully sent to Kafka:", response);
                }).catch(error => {
                    console.error("Kafka message failed to send:", error);
                });

                // await producer.disconnect();

    
            // Delete the local file after upload
            await fs.unlink(filePath);
            // console.log("Local file deleted after MinIO upload.");

            res.json({
                success: true,
                message: 'Video uploaded successfully.',
                // messageData
             });
    
        } catch (err) {
            console.error('Upload error:', err);
    
            try {
                // Ensure safe cleanup
                const fileData = req.files?.short_video || []; // Ensure `req.files.video` is always an array
                const file = Array.isArray(fileData) && fileData.length > 0 ? fileData[0] : null;
    
                if (file?.path) {
                    await fs.unlink(file.path);
                    console.warn("Local file deleted due to error.");
                }
            } catch (cleanupErr) {
                console.warn('Cleanup failed:', cleanupErr.message);
            }
    
            next(new CustomError({
                message: 'Failed to upload video',
                status_code: 500,
                error_code: 1085,
                details: {}
            }));
        }
    }

    static async uploadVideo(req, res, next) {
        try {
            const fileData = req.files?.video || []; // Ensure `req.files.video` is always an array
            const file = Array.isArray(fileData) && fileData.length > 0 ? fileData[0] : null;

            if (!file) {
                throw new CustomError({
                    message: 'Invalid file',
                    status_code: 400,
                    error_code: 1085,
                    details: {
                        name: 'Video file',
                        message: 'Missing video file or invalid fieldname'
                    }
                });
            }

            // const { videoTitle, categories, } = req.body;
            const video_id = req.generated_uuid;
            const originalName = file.originalname;
            const filename = file.filename;
            const accountId = req.access_token.account_id;
            // const size = file.size;
            const filePath = file.path;
            const bucketName = 'videos'; // minio bucket to upload and download data
            const indexName = 'groovvee_videos' //opensearch index to save data
            // const fileStream = ffs.createReadStream(filePath);
            let fileStream
            
            if (ffs.existsSync(filePath) ) {
                fileStream = ffs.createReadStream(filePath); // Use the fileStream
                }
    
            // Upload to MinIO

            try {
                const bucketExists = await minioClient.bucketExists(bucketName);
                if (!bucketExists) { //create the bucket if it doesn't exist
                  await minioClient.makeBucket(bucketName, 'us-east-1');
                } 
              } catch (error) {
                throw new CustomError({
                    message: 'There was an error uploading your video',
                    status_code: 400,
                    error_code: 1085,
                    details: {}
                })
              }

             const upload = await minioClient.putObject(bucketName, video_id, fileStream);

             if(!upload || !upload.etag){
                throw new CustomError({
                    message: 'There was an error uploading your video',
                    status_code: 400,
                    error_code: 1085,
                    details: {}
                })
             }

               //determine the index where the transcoded cid will be saved in opensearch

             const messageData = {
                ...req.body,
                video_id,
                originalName,
                filename,
                bucketName,
                indexName,
                accountId
             }

                await producer.connect();

                await producer.send({
                    topic: 'video-transcoding',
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

                // await producer.disconnect();

    
            // Delete the local file after upload
            await fs.unlink(filePath);
            // console.log("Local file deleted after MinIO upload.");
    
            res.json({
                success: true,
                message: 'Video uploaded successfully.',
                // messageData
             });
    
        } catch (err) {
            console.error('Upload error:', err);
    
            try {
                // Ensure safe cleanup

                const fileData = req.files?.video || []; // Ensure `req.files.video` is always an array
                const file = Array.isArray(fileData) && fileData.length > 0 ? fileData[0] : null;
    
                if (file?.path) {
                    await fs.unlink(file.path);
                    console.warn("Local file deleted due to error.");
                }
            } catch (cleanupErr) {
                console.warn('Cleanup failed:', cleanupErr.message);
            }
    
            next(new CustomError({
                message: 'Failed to upload video',
                status_code: 500,
                error_code: 1085,
                details: {}
            }));
        }
    }

    static async getVideos(req, res, next){
    try {
        const page = parseInt(req.query.page) || 1; // expects a req.query parameter
        const size = parseInt(req.query.size) || 10;
        
        const indexName = 'groovvee_videos'
        const allVideos = await video_model.getAllVideos({page,size,indexName});

        if(!allVideos){
            throw new CustomError({
                message: 'No videos found',
                status_code: 500,
                error_code: 1091
            })
        }

        const bucketName = 'videos';
        const EXPIRY_TIME = 60 * 10;

         const result = await Promise.all(
            allVideos.videos.map(async (video) => {
                let thumbnailUrl = null;
                try {
                    thumbnailUrl = await minioClient.presignedUrl(
                        'GET',
                        bucketName,
                        `${video.video_id}/thumbnail.jpg`,
                        EXPIRY_TIME
                    );
                } catch (error) {
                    console.error(`Error fetching thumbnail for video ${video.video_id}:`, error);
                    // thumbnailUrl remains null, which is what we want in case of an error
                }
        
                return {
                    video_id: video.video_id,
                    title: video.title,
                    category: video.category,
                    accountId: video.account_id,
                    thumbnail_url: thumbnailUrl,
                };
            })
        );
        
        res.status(200).json(result);

       
    } catch (error) {
        console.error("Error fetching videos:", error);
        next(error)
    }
    }

static async getAllShortVideos(req, res, next){
        try {
            const page = parseInt(req.query.page) || 1; // expects a req.query parameter
            const size = parseInt(req.query.size) || 10;
            
            const indexName = 'groovvee_short_videos'
            const allVideos = await video_model.getAllVideos({page,size,indexName});

            // console.log({allVideos})
    
            if(!allVideos){
                throw new CustomError({
                    message: 'No videos found',
                    status_code: 500,
                    error_code: 1091
                })
            }
    
            const bucketName = 'short-videos';
            const EXPIRY_TIME = 60 * 10;
    
            // console.log('openseacrh video', allVideos)

            const result = await Promise.all(
                allVideos.videos.map(async (video) => {
                    let thumbnailUrl = null;
                    try {
                        thumbnailUrl = await minioClient.presignedUrl(
                            'GET',
                            bucketName,
                            `${video.video_id}/thumbnail.jpg`,
                            EXPIRY_TIME
                        );
                    } catch (error) {
                        console.error(`Error fetching thumbnail for video ${video.video_id}:`, error);
                        // thumbnailUrl remains null, which is what we want in case of an error
                    }
            
                    return {
                        video_id: video.video_id,
                        title: video.title,
                        category: video.category,
                        accountId: video.account_id,
                        thumbnail_url: thumbnailUrl,
                    };
                })
            );
            
            res.status(200).json(result);
    
           
        } catch (error) {
            next(error)
        }
        }
    
    static async getVideoById(req, res, next){
        try{
        const {id} = req.params;
       
        const invalid_inputs = [];
        if(!id){ // check if id is missing
            invalid_inputs.push({
                name:'missing video id',
                message:'video id missing in query params'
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
        const indexName = 'groovvee_videos'
        const video = await video_model.getVideoById({indexName,id})
       
        if(!video){
            throw new CustomError({
                message: 'Video not found',
                status_code: 404,
                error_code: 1085,
                details: {}
            })
        }

        const bucketName = 'videos';
        const EXPIRY_TIME = 60 * 10; // set expiry time for the presigned url

        

        const thumbnailUrl = await minioClient.presignedUrl('GET', bucketName, `${video.video_id}/thumbnail.jpg`, EXPIRY_TIME);
        res.status(200).json({ ...video, thumbnail_url: thumbnailUrl });

        }catch(error){
            next(error)
        }
    }

    static async deleteShortVideoById(req, res, next){
        try{
            const id = req.query.video_id
            const account_id = req.access_token.account_id;

            // console.log({video_id, account_id})

            if(!id || !account_id){
                throw new CustomError({
                    message: 'Missing video_Id or account_id',
                    status_code: 400,
                    error_code: 1085,
                    details: {}
                })
            }

            const indexName = 'groovvee_short_videos';
            const bucketName = 'short-videos';

            const video = await video_model.getVideoById({indexName, id});

            if(!video){
                throw new CustomError({
                    message: 'Video file not found',
                    status_code: 404,
                    error_code: 1085,
                    details: {}
                })
            }

            if(video.account_id !== account_id){
                throw new CustomError({
                    message: 'Unauthorised',
                    status_code: 404,
                    error_code: 1085,
                    details: {}
                })
            }
            

            const deleteFromOpensearch = await video_model.deleteVideoById({indexName,id,account_id});

            if(deleteFromOpensearch.body.deleted == 0){
                throw new CustomError({
                    message: 'failed to delete video',
                    status_code: 400,
                    error_code: 1085,
                    details: {}
                })
            }

            try{
                await minioClient.removeObject(bucketName, id);
            }catch(error){
                console.error(error)
            }

            res.status(200).json({
                message:'video succeesfully deleted',
                status:'success'
            })

        }catch(error){
            next(error)
        }
    }

    static async deleteVideoById(req, res, next){
        try{
            const id = req.query.video_id
            const account_id = req.access_token.account_id;

            // console.log({video_id, account_id})

            if(!id || !account_id){
                throw new CustomError({
                    message: 'Missing video_Id or account_id',
                    status_code: 400,
                    error_code: 1085,
                    details: {}
                })
            }

            const indexName = 'groovvee_videos';
            const bucketName = 'videos';

            const video = await video_model.getVideoById({indexName, id});

            if(!video){
                throw new CustomError({
                    message: 'Video file not found',
                    status_code: 404,
                    error_code: 1085,
                    details: {}
                })
            }

            if(video.account_id !== account_id){
                throw new CustomError({
                    message: 'Unauthorised',
                    status_code: 404,
                    error_code: 1085,
                    details: {}
                })
            }
            

            const deleteFromOpensearch = await video_model.deleteVideoById({indexName,id,account_id});

            if(deleteFromOpensearch.body.deleted == 0){
                throw new CustomError({
                    message: 'failed to delete video',
                    status_code: 400,
                    error_code: 1085,
                    details: {}
                })
            }

            try{
                await minioClient.removeObject(bucketName, id);
            }catch(error){
                console.error(error)
            }

            res.status(200).json({
                message:'video succeesfully deleted',
                status:'success'
            })

        }catch(error){
            next(error)
        }
    }

    static async getShortVidById(req, res, next){
        try{
            const {id} = req.params;
           
            const invalid_inputs = [];
            if(!id){ // check if id is missing
                invalid_inputs.push({
                    name:'missing video id',
                    message:'video id missing in query params'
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
            const indexName = 'groovvee_short_videos'
            const video = await video_model.getVideoById({indexName,id})
           
            if(!video){
                throw new CustomError({
                    message: 'Video not found',
                    status_code: 404,
                    error_code: 1085,
                    details: {}
                })
            }
    
            const bucketName = 'short-videos';
            const EXPIRY_TIME = 60 * 10; // set expiry time for the presigned url
    
            const thumbnailUrl = await minioClient.presignedUrl('GET', bucketName, `${video.video_id}/thumbnail.jpg`, EXPIRY_TIME);
            res.status(200).json({ ...video, thumbnail_url: thumbnailUrl });
            
            // res.status(200).json({
            //     success:true,
            //     data:video
            // })
    
            }catch(error){
                next(error)
            }
    }

    // static async streamVideos(req, res, next){
    //     try {
    //         const { id } = req.params;
    //         const indexName = 'groovvee_videos';
    //         const bucketName = 'videos';
    
    //         const video = await video_model.getVideoById({ indexName, id });
    
    //         if (!video || !video.transcoded) {
    //             throw new CustomError({
    //                 message: 'Video not available',
    //                 status_code: 400,
    //                 error_code: 1085,
    //                 details: {}
    //             });
    //         }
    
    //         const stream = await minioClient.getObject(bucketName, `${id}/master.m3u8`);
    
    //         // Read stream content into a string
    //         let playlist = '';
    //         stream.on('data', chunk => playlist += chunk.toString());
    //         stream.on('end', () => {
    //             // Rewrite paths to go through proxy
    //             const rewritten = playlist.replace(/(\d+p\/index\.m3u8)/g, match => {
    //                 return `/videos/${id}/hls/${match}`;
    //             });
    
    //             res.setHeader('Content-Type', 'application/vnd.apple.mpegurl');
    //             res.send(rewritten);
    //         });
    //         stream.on('error', next);
    //     } catch (error) {
    //         next(error);
    //     }
    // }
      
    static async proxyHLS(req, res, next) {
        try {
          const { id } = req.params;
          const filePath = req.params[0]; // e.g., "480p/index.m3u8" or "segment_000.ts"
          const bucketName = 'videos';
        //   console.log(filePath)
      
          if (!id || !filePath) {
            throw new CustomError({
              message: 'Invalid stream request',
              status_code: 400,
              error_code: 1086,
              details: {}
            });
          }
      
          const objectKey = `${id}/${filePath}`;
        //   console.log({objectKey})

          try {
            // Check if the video or segment exists first
            await minioClient.statObject(bucketName, objectKey);
          } catch (err) {
            // Handle specific case where object is not found
            if (err.code === 'NoSuchKey' || err.code === 'NotFound') {
              throw new CustomError({
                message: 'Video or segment not found',
                status_code: 404,
                error_code: 4041,
                details: { objectKey }
              });
            }
          
            // For all other MinIO-related issues
            console.error('Error checking object in MinIO:', err);
            throw new CustomError({
              message: 'Error accessing video file',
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
            const basePath = `/v1/videos/${id}/hls/`;

            const currentFolder = filePath.substring(0, filePath.lastIndexOf('/') + 1); // e.g., "360p/"

            content = content
            .replace(/([^\s"']+\.m3u8)/g, (match) => {
                return `${basePath}${currentFolder}${match}`;
            })
            .replace(/([^\s"']+\.ts)/g, (match) => {
                return `${basePath}${currentFolder}${match}`;
            });

      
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

      static async proxyShortHLS(req, res, next) {
        try {
          const { id } = req.params;
          const filePath = req.params[0]; // e.g., "480p/index.m3u8" or "segment_000.ts"
          const bucketName = 'short-videos';
        //   console.log(filePath)
      
          if (!id || !filePath) {
            throw new CustomError({
              message: 'Invalid stream request',
              status_code: 400,
              error_code: 1086,
              details: {}
            });
          }
      
          const objectKey = `${id}/${filePath}`;
        //   console.log({objectKey})

        try {
            // Check if the video or segment exists first
            await minioClient.statObject(bucketName, objectKey);
          } catch (err) {
            // Handle specific case where object is not found
            if (err.code === 'NoSuchKey' || err.code === 'NotFound') {
              throw new CustomError({
                message: 'Video or segment not found',
                status_code: 404,
                error_code: 4041,
                details: { objectKey }
              });
            }
          
            // For all other MinIO-related issues
            console.error('Error checking object in MinIO:', err);
            throw new CustomError({
              message: 'Error accessing video file',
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
            const basePath = `/v1/videos/${id}/hls/`;

            const currentFolder = filePath.substring(0, filePath.lastIndexOf('/') + 1); // e.g., "360p/"

            content = content
            .replace(/([^\s"']+\.m3u8)/g, (match) => {
                return `${basePath}${currentFolder}${match}`;
            })
            .replace(/([^\s"']+\.ts)/g, (match) => {
                return `${basePath}${currentFolder}${match}`;
            });

      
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
      
      
    /**
     * Get the list you can categories a video to.
     */
    static async getVideoCategories(req, res, next) {
        try {
            // default fields to retrieve
            let default_fields = [
                'category_id',
                'name',
                'created_time'
            ];

            if (req.query.fields) { // check if fields is specified
                const request_fields = req.query.fields.split(',');

                // check if fields contains unknown field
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
            const response = await video_model.getVideoCategories(default_fields);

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

  

    static async setVideoDetails(req, res, next) {
        try {
            // get account associated with the video
            const video = await video_model.getVideoById(req.params.video_id, ['account_id']);

            // check if the video exist
            if (video === null) {
                throw new CustomError({
                    message: 'Video does not exist',
                    status_code: 404,
                    error_code: 1065,
                    details: {}
                });
            }

            // user can only access their resources if the possession is "own"
            if (req.access_token.possession === 'own') {
                if (!(video.account_id === req.access_token.account_id)) {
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

            // update the uploaded video's attribute
            await video_model.updateVideoAttributes(
                req.params.video_id,
                update_attribute_names,
                update_attribute_values
            );

            // send response back to the client
            res.status(200);
            res.json({
                success: true,
                message: 'Updated successfully',
                data: {
                    video_id: req.params.video_id
                }
            });

        } catch (error) {
            // pass the error to next middleware
            next(error);
        }
    }

    static async publishVideos(req, res, next) {
        try {
            // get account associated with the video
            const video = await video_model.getVideoById(
                req.params.video_id, 
                [
                    'account_id',
                    'title',
                    'description',
                    'category',
                    'visibility',
                    'transcode_status'
                ]
            );

            // check if the video exist
            if (video == null) {
                throw new CustomError({
                    message: 'Video does not exist',
                    status_code: 404,
                    error_code: 1065,
                    details: {}
                });
            }

            // user can only access their resources if the possession is "own"
            if (req.access_token.possession == 'own') {
                if (!(video.account_id == req.access_token.account_id)) {
                    throw new CustomError({
                        message: 'Not authorized',
                        status_code: 403,
                        error_code: 1008,
                        details: {}
                    });
                }
            }

            // check if the video has been published
            if (video.visibility == 'public') {
                throw new CustomError({
                    message: 'Video already published',
                    status_code: 409,
                    error_code: 1066,
                    details: {}
                });
            }

            // check if the uploaded video have been processed
            if (video.transcode_status !== 'done') {
                throw new CustomError({
                    message: "Video's source not available",
                    status_code: 425,
                    error_code: 1068,
                    details: {}
                });
            }

            let required_attribute_provided = true;

            // check if the needed video's attributes is provided
            if (typeof video.title == 'undefined' || /^[ ]*$/.test(video.title)) {
                required_attribute_provided = false;

            } else if (typeof video.description == 'undefined' || /^[ ]*$/.test(video.description)) {
                required_attribute_provided = false;

            } else if (typeof video.category == 'undefined' || /^[ ]*$/.test(video.category)) {
                required_attribute_provided = false;
            }

            if (!required_attribute_provided) {
                throw new CustomError({
                    message: "Required video's attribute not provided",
                    status_code: 400,
                    error_code: 1064,
                    details: {}
                });
            }

            // update the visibility to publish the video
            await video_model.updateVideoAttributes(
                req.params.video_id,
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
                    video_id: req.params.video_id
                }
            });

        } catch (error) {
            // pass the error to next middleware
            next(error);
        }
    }


    /**
     * Add view count for a video
     */
    static async addView(req, res, next) {
        try {
            // get the current view count from database
            const video = await video_model.getVideoById(
                req.params.video_id,
                [
                    'visibility',
                    'stream',
                    'view_count'
                ]
            );

            // check if the video exist
            if (video == null) {
                throw new CustomError({
                    message: 'Video does not exist',
                    status_code: 404,
                    error_code: 1065,
                    details: {}
                });
            }

            // check if the video is publically accessible
            if (video.visibility !== 'public') {
                throw new CustomError({
                    message: 'Video is not publically accessible',
                    status_code: 400,
                    error_code: 1064,
                    details: {}
                });
            }

            const account_id = req.access_token.account_id; // extract account ID
            const client_ip_address = req.header('x-forwarded-for') || req.socket.remoteAddress;
            const play_duration = parseInt(video.stream[0].duration); // in seconds
            const current_time = Math.floor(Date.now() / 1000); // in seconds

            // get number of times a user has viewied a video in 24 hours
            let [view_count, count_cooldown_time] = await gRedisClient
                .multi()
                .get(`${account_id}-${req.params.video_id}`)
                .get(`${account_id}-${req.params.video_id}-time`)
                .exec();

            // check if the counter is set up already
            if (view_count == null) {
                count_cooldown_time = current_time + (play_duration > 60 ? play_duration - 60 : play_duration);

                // set the expiration time to 24 hours
                await gRedisClient
                    .multi()
                    .set(`${account_id}-${req.params.video_id}`, 1, { EX: 60 * 60 * 24 })
                    .set(`${account_id}-${req.params.video_id}-time`, count_cooldown_time, { EX: 60 * 60 * 24 })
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
                        .incr(`${account_id}-${req.params.video_id}`)
                        .incrBy(`${account_id}-${req.params.video_id}-time`, incr_cooldown_time_by) // use this to avoid resetting the TTL
                        .exec();
                }

                // increment video view count by one
                [view_count,] = await gRedisClient
                    .multi()
                    .incr(`view-count-${req.params.video_id}`)
                    .expire(`view-count-${req.params.video_id}`, 60 * 10) // update the expiration to 10 minutes
                    .exec();

                // check if video view count should be initialise
                if (view_count == 1) { // if the value is one, it means that the view count is not yet initialised (or cached)
                    // increment view count by an amount
                    view_count = await gRedisClient.incrBy(
                        `view-count-${req.params.video_id}`, 
                        video.view_count
                    );
                }

                // push message to AWS MSK serverless
                const producer = kafka.producer();

                // producing
                try {
                    await producer.connect();
                    await producer.send({
                        topic: 'video-view-count',
                        messages: [
                            {
                                value: JSON.stringify({
                                    view_id: ULID.ulid(),
                                    video_id: req.params.video_id,
                                    account_id,
                                    client_ip_address,
                                    video_view_count: view_count,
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

    /**
     * Get view count of a video
     */
    static async getViewCount(req, res, next) {
        try {
            // get video view count
            let view_count = await gRedisClient.get(`view-count-${req.params.video_id}`);

            // check if the count is not set
            if (view_count == null) {
                // get the current view count from database
                const video = await video_model.getVideoById(
                    req.params.video_id,
                    ['view_count']
                );

                // check if the video does not exist
                if (video == null) {
                    throw new CustomError({
                        message: 'Video does not exist',
                        status_code: 404,
                        error_code: 1065,
                        details: {}
                    });
                }

                // set video's view count if is not already exist
                await gRedisClient.set(
                    `view-count-${req.params.video_id}`,
                    video.view_count,
                    { EX: 60 * 10, NX: true }
                );

                // set current video's view count
                view_count = video.view_count;

            } else {
                // update the expiration to 10 minutes
                await gRedisClient.expire(`view-count-${req.params.video_id}`, 60 * 10);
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
     * Create feedback for the uploaded video.
     */
    static async createVideoFeedback(req, res, next) {
        try {
            let video_id = req.query.id;

            // get the current feedback count from the database
            const video = await video_model.getVideoById(
                video_id,
                ['like_count', 'dislike_count']
            );

            // check if the video exist
            if (video == null) {
                throw new CustomError({
                    message: 'Video does not exist',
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
                .get(`feedback-${account_id}-${video_id}`)
                .set(`feedback-${account_id}-${video_id}`, req.body.type, { EX: 60 * 10 }) // expire in 10 minutes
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
                // get user's feedback for a video if exist
                feedback = await video_model.getUserFeedbackById(
                    utils.combineULIDs(ULID, account_id, video_id),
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

            // check if the user have like or dislike this video before and decrement the count
            if (cached_feedback == unset_feedback || feedback !== null) {
                let count = parseInt(video[`${unset_feedback}_count`] - 1);

                // check if the video's feedback count is cached
                if (await gRedisClient.exists(`feedback-${unset_feedback}-${video_id}`)) {
                    // decrement count by one
                    [count,] = await gRedisClient
                        .multi()
                        .decr(`feedback-${unset_feedback}-${video_id}`)
                        .expire(`feedback-${unset_feedback}-${video_id}`, 60 * 10) // expire in 10 minutes
                        .exec();
                    
                } else { // video's feedback count is not cached
                    [, count] = await gRedisClient
                        .multi()
                        .set(`feedback-${unset_feedback}-${video_id}`, count + 1, { EX: 60 * 10, NX: true })
                        .decr(`feedback-${unset_feedback}-${video_id}`)
                        .expire(`feedback-${unset_feedback}-${video_id}`, 60 * 10) // expire in 10 minutes
                        .exec();
                }

                // send message to decrement count
                messages.push({
                    value: JSON.stringify({
                        command: 'decrement',
                        feedback: unset_feedback,
                        video_id: video_id,
                        account_id,
                        feedback_count: count
                    })
                });
            }

            // increment the feedback count by one.
            let [feedback_count,] = await gRedisClient
                .multi()
                .incr(`feedback-${req.body.type}-${video_id}`)
                .expire(`feedback-${req.body.type}-${video_id}`, 60 * 10) // expire in 10 minutes
                .exec();

            // check if the feedback count should be initialise
            if (feedback_count == 1) {
                // increment count by an amount
                feedback_count = await gRedisClient.incrBy(
                    `feedback-${req.body.type}-${video_id}`,
                    video[`${req.body.type}_count`]
                );
            }

            // add feedback message
            messages.push({
                value: JSON.stringify({
                    command: 'add',
                    feedback_id: utils.combineULIDs(ULID, account_id, video_id),
                    feedback: req.body.type,
                    video_id: req.query.id,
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
                    topic: 'video-feedback-count',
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

    /** 
     * Get video feedback.
     */
    static async getVideoFeedback(req, res, next) {
        try {
            let feedback = {};
            let video_id = req.query.id;

            // get video feedbacks
            let [like_count, dislike_count] = await gRedisClient
                .multi()
                .get(`feedback-like-${video_id}`)
                .get(`feedback-dislike-${video_id}`)
                .exec();

            // no feedback is cached
            if (like_count == null && dislike_count == null) {
                // fetch feedbacks from database
                const video = await video_model.getVideoById(
                    video_id,
                    ['like_count', 'dislike_count']
                );

                // check if the video exist
                if (video == null) {
                    throw new CustomError({
                        message: 'Video does not exist',
                        status_code: 404,
                        error_code: 1065,
                        details: {}
                    });
                }

                // store the feedbacks in Redis (cache)
                await gRedisClient
                    .multi()
                    .set(`feedback-like-${video_id}`, video.like_count, { EX: 60 * 10, NX: true })
                    .set(`feedback-dislike-${video_id}`, video.dislike_count, { EX: 60 * 10, NX: true })
                    .exec();

                // set the feedbacks' count that will be returned
                feedback.like_count = parseInt(video.like_count);
                feedback.dislike_count = parseInt(video.dislike_count);

            } else if (like_count == null) { // only dislike feedback is cached
                // fetch feedbacks from database
                const video = await video_model.getVideoById(video_id, ['like_count']);

                // store the feedbacks in Redis (cache)
                await gRedisClient
                    .multi()
                    .set(`feedback-like-${video_id}`, video.like_count, { EX: 60 * 10, NX: true })
                    .expire(`feedback-dislike-${video_id}`, 60 * 10) // update the expiration to 10 minutes
                    .exec();

                // set the feedbacks' count that will be returned
                feedback.like_count = parseInt(video.like_count);
                feedback.dislike_count = parseInt(dislike_count);

            } else if (dislike_count == null) { // only like feedback is cached
                // fetch feedbacks from database
                const video = await video_model.getVideoById(video_id, ['dislike_count']);

                // store the feedbacks in Redis (cache)
                await gRedisClient
                    .multi()
                    .set(`feedback-dislike-${video_id}`, video.dislike_count, { EX: 60 * 10, NX: true })
                    .expire(`feedback-like-${video_id}`, 60 * 10) // update the expiration to 10 minutes
                    .exec();

                // set the feedbacks' count that will be returned
                feedback.like_count = parseInt(like_count);
                feedback.dislike_count = parseInt(video.dislike_count);

            } else { // both feedback is cached
                // update the expiration to 10 minutes
                await gRedisClient
                    .multi()
                    .expire(`feedback-like-${video_id}`, 60 * 10)
                    .expire(`feedback-dislike-${video_id}`, 60 * 10)
                    .exec();

                // set the feedbacks' count that will be returned
                feedback.like_count = parseInt(like_count);
                feedback.dislike_count = parseInt(dislike_count);
            }

            // extract account ID
            const account_id = req.access_token.account_id;

            // get user's feedback
            let user_feedback = await gRedisClient.get(`feedback-${account_id}-${video_id}`);

            // check to fetch from the database (OpenSearch)
            if (user_feedback == null) {
                // get user's feedback for a video if exist
                user_feedback = await video_model.getUserFeedbackById(
                    utils.combineULIDs(ULID, account_id, video_id),
                    ['like_dislike']
                );

                // check if the user's feedback does not exist
                if (user_feedback == null) {
                    feedback.user_feedback = {
                        is_liked: false,
                        is_disliked: false
                    }

                    user_feedback = 'none';

                } else { // user's feedback does not exist
                    feedback.user_feedback = {
                        is_liked: user_feedback.like_dislike == 1 ? true : false,
                        is_disliked: user_feedback.like_dislike == 0 ? true : false
                    }

                    user_feedback = user_feedback.like_dislike == 1 ? 'like' : 'dislike';
                }

            } else { // user's feedback is cached
                if (user_feedback == 'none') {
                    feedback.user_feedback = {
                        is_liked: false,
                        is_disliked: false
                    }

                } else {
                    feedback.user_feedback = {
                        is_liked: user_feedback == 'like' ? true : false,
                        is_disliked: user_feedback == 'dislike' ? true : false
                    }
                }
            }

            // cache user's feedback
            await gRedisClient.set(
                `feedback-${account_id}-${req.params.video_id}`, 
                user_feedback, 
                { EX: 60 * 10 }
            );

            // send response back to the client
            res.status(200);
            res.json({
                success: true,
                data: feedback
            });

        } catch (error) {
            // pass the error to next middleware
            next(error);
        }
    }

    /** 
     * Remove video feedback.
     */
    static async removeVideoFeedback(req, res, next) {
        try {
            let video_id = req.query.id;

            // get the current feedback count from the database
            const video = await video_model.getVideoById(
                video_id,
                ['like_count', 'dislike_count']
            );

            // check if the video exist
            if (video == null) {
                throw new CustomError({
                    message: 'Video does not exist',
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

            // retrieve data from Redis (cache)
            let [cached_feedback, feedback_count] = await gRedisClient
                .multi()
                .get(`feedback-${account_id}-${video_id}`)
                .get(`feedback-${req.body.type}-${video_id}`)
                .exec();

            // check if the user's feedback have been removed
            if (cached_feedback == 'none') {
                throw new CustomError({
                    message: 'Feedback already removed',
                    status_code: 409,
                    error_code: 1066,
                    details: {}
                });
            }

            // check if the feedback already exist
            if (cached_feedback == null) {
                let feedback = await video_model.getUserFeedbackById(
                    utils.combineULIDs(ULID, account_id, video_id),
                    ['like_dislike']
                );

                // check if feedback exist
                if (feedback == null) {
                    throw new CustomError({
                        message: 'Feedback not found',
                        status_code: 404,
                        error_code: 1065,
                        details: {}
                    });
                }

                // set feedback
                cached_feedback = feedback.like_dislike == 1 ? 'like' : 'dislike';
            }

            // check if the feedback is different from the one you wanted to remove
            if (cached_feedback !== req.body.type) {
                throw new CustomError({
                    message: 'Invalid operation',
                    status_code: 400,
                    error_code: 1064,
                    details: {}
                });
            }

            // check if the video's feedback count is not cached
            if (feedback_count == null) {
                // set feedback count
                feedback_count = video[`${req.body.type}_count`] - 1;

                // update the data in Redis (cache)
                [, feedback_count] = await gRedisClient
                    .multi()
                    .set(`feedback-${req.body.type}-${video_id}`, feedback_count + 1, { EX: 60 * 10, NX: true })
                    .decr(`feedback-${req.body.type}-${video_id}`)
                    .expire(`feedback-${req.body.type}-${video_id}`, 60 * 10) // expire in 10 minutes
                    .set(`feedback-${account_id}-${video_id}`, 'none', { EX: 60 * 10 })
                    .exec();

            } else {
                // update the data in Redis (cache)
                [feedback_count,] = await gRedisClient
                    .multi()
                    .decr(`feedback-${req.body.type}-${video_id}`)
                    .expire(`feedback-${req.body.type}-${video_id}`, 60 * 10) // expire in 10 minutes
                    .set(`feedback-${account_id}-${video_id}`, 'none', { EX: 60 * 10 })
                    .exec();
            }

            // push message to AWS MSK serverless
            const producer = kafka.producer();

            // producing
            try {
                await producer.connect();
                await producer.send({
                    topic: 'video-feedback-count',
                    messages: [
                        {
                            value: JSON.stringify({
                                command: 'remove',
                                feedback_id: utils.combineULIDs(ULID, account_id, video_id),
                                feedback: req.body.type,
                                video_id: video_id,
                                account_id,
                                feedback_count
                            })
                        }
                    ]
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
                    feedback_count: parseInt(feedback_count)
                }
            });

        } catch (error) {
            // pass the error to next middleware
            next(error);
        }
    }

    /**
     * Upload thumbnail for a video.
     */
    static async uploadVideoThumbnail(req, res, next) {
        try {
            // get account associated with the video
            const video = await video_model.getVideoById(
                req.params.video_id,
                [
                    'account_id'
                ]
            );

            // check if the video exist
            if (video == null) {
                throw new CustomError({
                    message: 'Video does not exist',
                    status_code: 404,
                    error_code: 1065,
                    details: {}
                });
            }

            // list of supported media types
            const supported_image_types = [
                'image/jpeg',
                'image/jpg',
                'image/png',
                'image/webp'
            ];

            const invalid_inputs = []; // user's invalid input
            let set_thumbnail = true; // default value

            if (req.query.set_thumbnail) { // optional
                // check if the provided value is not correct
                if (!/^(true|false)$/.test(req.query.set_thumbnail)) {
                    invalid_inputs.push({
                        name: 'set_thumbnail',
                        message: 'Invalid input'
                    });
                }

                set_thumbnail = req.query.set_thumbnail;
            }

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

            } else if (!supported_image_types.includes(req.body.metadata.type)) {
                invalid_inputs.push({
                    name: 'metadata.type',
                    message: 'Image is not supported'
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

            // user can only access their resources if the possession is "own"
            if (req.access_token.possession == 'own') {
                if (!(video.account_id == req.access_token.account_id)) {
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

            const file_extension = req.body.metadata.type.split('/')[1]; // get file extension
            const thumbnail_id = ULID.ulid(); // ULID is a 26 character long string
            const object_name = `video-thumbnail/${thumbnail_id}_${req.params.video_id}_${set_thumbnail == true ? '1' : '0'}.${file_extension}`; // set object name
            const reset_timeout = 60 * 10; // signed URL expires in 10 minutes

            // set up the conditions for the upload
            const conditions = [
                ['content-length-range', 0, 2097152], // restrict uploaded image size to 2MB
                ['starts-with', '$Content-Type', req.body.metadata.type] // content type restrictions
            ];

            // define the parameters for the getSignedUrl method
            const params = {
                Bucket: gConfig.AWS_INPUT_BUCKET_NAME,
                Fields: {
                    'Content-Type': req.body.metadata.type
                },
                Key: object_name,
                Expires: reset_timeout,
                Conditions: conditions
            };

            // create signed URL
            const presigned_post = await createPresignedPost(s3Client, params);

            // return response to client
            res.status(200);
            res.json({
                success: true,
                data: {
                    thumbnail_id,
                    presigned_post
                }
            });

        } catch (error) {
            // pass the error to next middleware
            next(error);
        }
    }

    /**
     * Select video thumbnail that will be featured.
     */
    static async selectVideoThumbnail(req, res, next) {
        try {
            // get account associated with the video
            const video = await video_model.getVideoById(
                req.params.video_id,
                ['account_id', 'thumbnails']
            );

            // check if the video exist
            if (video == null) {
                throw new CustomError({
                    message: 'Video does not exist',
                    status_code: 404,
                    error_code: 1065,
                    details: {}
                });
            }

            // user can only access their resources if the possession is "own"
            if (req.access_token.possession == 'own') {
                if (!(video.account_id == req.access_token.account_id)) {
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

            let thumbnail_selected = false;
            let featured_thumbnail = null;
            let prepared_thumbnails = [];

            // iterate through the thumbnail list
            for (const thumbnail of video.thumbnails) {
                // check if thumbnail exist
                if (thumbnail.id == req.params.thumbnail_id) {
                    featured_thumbnail = {
                        size: {
                            width: thumbnail.size.width,
                            height: thumbnail.size.height
                        },
                        url: thumbnail.url
                    };
                    thumbnail_selected = thumbnail.selected;

                    prepared_thumbnails.push({
                        id: thumbnail.id,
                        size: {
                            width: thumbnail.size.width,
                            height: thumbnail.size.height
                        },
                        url: thumbnail.url,
                        selected: true
                    });

                } else {
                    prepared_thumbnails.push({
                        id: thumbnail.id,
                        size: {
                            width: thumbnail.size.width,
                            height: thumbnail.size.height
                        },
                        url: thumbnail.url,
                        selected: false
                    });
                }
            }

            // check if thumbnail ID is valid
            if (featured_thumbnail == null) {
                throw new CustomError({
                    message: 'Thumbnail does not exist',
                    status_code: 404,
                    error_code: 1065,
                    details: {}
                });
            }

            // check if the thumbnail is not already selected
            if (!thumbnail_selected) {
                await video_model.updateVideoAttributes(
                    req.params.video_id,
                    [
                        'thumbnails',
                        'featured_thumbnail',
                        'updated_at'
                    ],
                    [
                        prepared_thumbnails,
                        featured_thumbnail,
                        Date.now() // milliseconds since epoch time
                    ]
                );
            }

            // return response to client
            res.status(200);
            res.json({
                success: true,
                data: {
                    thumbnail: featured_thumbnail
                }
            });

        } catch (error) {
            // pass the error to next middleware
            next(error);
        }
    }

    /**
     * Get list of video thumbnail.
     */
    static async getVideoThumbnails(req, res, next) {
        try {
            // get account associated with the video
            const video = await video_model.getVideoById(
                req.params.video_id,
                ['account_id', 'thumbnails']
            );

            // check if the video exist
            if (video == null) {
                throw new CustomError({
                    message: 'Video does not exist',
                    status_code: 404,
                    error_code: 1065,
                    details: {}
                });
            }

            // user can only access their resources if the possession is "own"
            if (req.access_token.possession == 'own') {
                if (!(video.account_id == req.access_token.account_id)) {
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

            // default fields to retrieve
            let default_fields = [
                'id',
                'size',
                'url',
                'selected'
            ];

            if (req.query.fields) { // check if fields is specified
                const request_fields = req.query.fields.split(',');

                // check if fields contains unknown field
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

            // retrieve only the needed attribute
            const thumbnails = [];

            for (const thumbnail of video.thumbnails) {
                const thumbnail_attributes = {};

                for (const field of default_fields) {
                    thumbnail_attributes[field] = thumbnail[field];
                }

                thumbnails.push(thumbnail_attributes);
            }

            // return response to client
            res.status(200);
            res.json({
                success: true,
                data: thumbnails
            });

        } catch (error) {
            // pass the error to next middleware
            next(error);
        }
    }

    /**
     * Delete uploaded video thumbnail.
     */
    static async removeVideoThumbnail(req, res, next) {
        try {
            // get account associated with the video
            const video = await video_model.getVideoById(
                req.params.video_id,
                ['account_id', 'thumbnails']
            );

            // check if the video exist
            if (video == null) {
                throw new CustomError({
                    message: 'Video does not exist',
                    status_code: 404,
                    error_code: 1065,
                    details: {}
                });
            }

            // user can only access their resources if the possession is "own"
            if (req.access_token.possession == 'own') {
                if (!(video.account_id == req.access_token.account_id)) {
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

            let thumbnail_selected = false;
            let delete_thumbnail = null;
            let prepared_thumbnails = [];

            // iterate through the thumbnail list
            for (const thumbnail of video.thumbnails) {
                // check if thumbnail exist
                if (thumbnail.id == req.params.thumbnail_id) {
                    delete_thumbnail = thumbnail.url;
                    thumbnail_selected = thumbnail.selected;

                } else {
                    prepared_thumbnails.push({
                        id: thumbnail.id,
                        size: {
                            width: thumbnail.size.width,
                            height: thumbnail.size.height
                        },
                        url: thumbnail.url,
                        selected: thumbnail.selected
                    });
                }
            }

            // check if thumbnail ID is valid
            if (delete_thumbnail == null) {
                throw new CustomError({
                    message: 'Thumbnail does not exist',
                    status_code: 404,
                    error_code: 1065,
                    details: {}
                });
            }

            // check if the thumbnail is already selected
            if (thumbnail_selected) {
                throw new CustomError({
                    message: 'Thumbnail can not be deleted',
                    status_code: 400,
                    error_code: 1064,
                    details: {}
                });
            }

            // delete the thumbnail from s3 bucket
            await s3Client.send(new DeleteObjectCommand({
                Bucket: gConfig.AWS_OUTPUT_BUCKET_NAME,
                Key: delete_thumbnail.replace(`${gConfig.AWS_DISTRIBUTION_DOMAIN_NAME}/`, '')
            }));

            // update the list
            await video_model.updateVideoAttributes(
                req.params.video_id,
                [
                    'thumbnails', 
                    'update_at'
                ],
                [
                    prepared_thumbnails, 
                    Date.now() // milliseconds since epoch time
                ]
            );

            // return response to client
            res.status(200);
            res.json({
                success: true,
                message: 'Deleted successfully'
            });

        } catch (error) {
            // pass the error to next middleware
            next(error);
        }
    }

    /**
     * Create a comment for a video.
     */
    static async createVideoComment(req, res, next) {
        try {
            // get video comment count
            const video = await video_model.getVideoById(
                req.params.video_id,
                ['comment_count']
            );

            // check if the video exist
            if (video == null) {
                throw new CustomError({
                    message: 'Video does not exist',
                    status_code: 404,
                    error_code: 1065,
                    details: {}
                });
            }

            let level = 1;
            let error_message = null;
            let target_exist;

            // check if the query level is provided
            if (req.query.level) {
                if (!/^[1-2]{1}$/.test(req.query.level)) {
                    error_message = 'Invalid level value';
                }

                level = parseInt(req.query.level);
            }

            // query "comment_id" must be provided
            if (level > 1 && !req.params.comment_id) {
                error_message = 'Query comment_id not provided';
            }

            // check if the query was invalid
            if (error_message !== null) {
                throw new CustomError({
                    message: error_message,
                    status_code: 400,
                    error_code: 1085,
                    details: {}
                });
            }

            // check if the target is video or comment
            if (level == 1) {
                target_exist = true;

            } else { // level 2
                target_exist = await video_model.getCommentById(req.params.comment_id, ['1']);
            }

            // check if the video exist
            if (!target_exist) {
                throw new CustomError({
                    message: 'Comment does not exist',
                    status_code: 404,
                    error_code: 1065,
                    details: {}
                });
            }

            const invalid_inputs = []; // user's invalid input

            if (!req.body.comment) { // required
                invalid_inputs.push({
                    name: 'comment',
                    message: 'Input required'
                });

            } else if (req.body.comment.length > 500) {
                invalid_inputs.push({
                    name: 'comment',
                    message: 'Maximum of 500 characters exceeded'
                });
            }

            // You can moderate the comment here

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

            // generate comment ID
            const comment_id = ULID.ulid(); // ULID is a 26 character long string

            if (level == '1') {
                // insert comment to database
                await video_model.insertVideoComment(
                    req.params.video_id,
                    comment_id,
                    req.access_token.account_id,
                    req.body.comment
                );

            } else {
                // insert reply to database
                await video_model.insertVideoSubcomment(
                    req.params.comment_id,
                    comment_id,
                    req.access_token.account_id,
                    req.body.comment
                );
            }

            // increment video comment count by one
            let [comment_count,] = await gRedisClient
                .multi()
                .incr(`comment-count-${req.params.video_id}`)
                .expire(`comment-count-${req.params.video_id}`, 60 * 10) // update the expiration to 10 minutes
                .exec();

            // check if video view count should be initialise
            if (comment_count == 1) { // if the value is one, it means that the view count is not yet initialised (or cached)
                // increment view count by an amount
                comment_count = await gRedisClient.incrBy(
                    `comment-count-${req.params.video_id}`, 
                    video.comment_count
                );
            }

            // push message to AWS MSK serverless
            const producer = kafka.producer();

            // producing
            try {
                await producer.connect();
                await producer.send({
                    topic: 'video-comment-count',
                    messages: [
                        {
                            value: JSON.stringify({
                                command: 'increment',
                                video_id: req.params.video_id,
                                video_comment_count: comment_count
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

            // return response
            res.status(201);
            res.json({
                success: true,
                message: 'Comment created successfully',
                data: {
                    comment_id,
                    comment: req.body.comment
                }
            });

        } catch (error) {
            // pass the error to next middleware
            next(error);
        }
    }

    /**
     * Get all the comment for a video.
     */
    static async getVideoComments(req, res, next) {
        try {
            // check if the video exist
            if (!await video_model.videoExist(req.params.video_id)) {
                throw new CustomError({
                    message: 'Video does not exist',
                    status_code: 404,
                    error_code: 1065,
                    details: {}
                });
            }

            let target_id;
            let level = 1;
            let user_feedback = false;
            let error_message = null;
            let target_exist;
            let default_fields;

            // check if the query level is provided
            if (req.query.level) {
                if (!/^[1-2]{1}$/.test(req.query.level)) {
                    error_message = 'Invalid level value';
                }

                level = parseInt(req.query.level);
            }

            // query "comment_id" must be provided
            if (level > 1 && !req.query.comment_id) {
                error_message = 'Query comment_id not provided';
            }

            // check if the query user_feedback is provided
            if (req.query.user_feedback) {
                if (!/^(true|false)$/.test(req.query.user_feedback)) {
                    error_message = 'Invalid user_feedback value';
                }

                user_feedback = req.query.user_feedback == 'true';
            }

            // check if the query was invalid
            if (error_message !== null) {
                throw new CustomError({
                    message: error_message,
                    status_code: 400,
                    error_code: 1085,
                    details: {}
                });
            }

            // check if the target is video or comment
            if (level == 1) {
                target_exist = true;
                target_id = req.params.video_id;

                // default query fields
                default_fields = [
                    'comment_id',
                    'account',
                    'comment',
                    'reply_count',
                    'like_count',
                    'dislike_count',
                    'created_time',
                    'updated_time'
                ];

            } else { // level 2
                target_exist = await video_model.getCommentById(
                    req.query.comment_id, 
                    ['reply_count']
                );
                target_id = req.query.comment_id;

                // default query fields
                default_fields = [
                    'comment_id',
                    'account',
                    'comment',
                    'like_count',
                    'dislike_count',
                    'created_time',
                    'updated_time'
                ];
            }

            // check if the video exist
            if (!target_exist) {
                throw new CustomError({
                    message: 'Comment does not exist',
                    status_code: 404,
                    error_code: 1065,
                    details: {}
                });
            }

            // default pagination
            const default_pagination = {
                cursor: null,
                direction: 'next',
                limit: 50
            };

            if (req.query.fields) { // check if fields is specified
                const request_fields = req.query.fields.split(',');

                // check if fields contains unknown field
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

            // check if client want to paginate through the data
            if (req.query.next_cursor) {
                // check if the pagination is valid
                if (!/^[0-9A-Z]{26}$/i.test(req.query.next_cursor)) {
                    throw new CustomError({
                        message: 'Invalid next_cursor',
                        status_code: 400,
                        error_code: 1086,
                        details: {}
                    });
                }

                // set the pagination
                default_pagination.cursor = req.query.next_cursor;

            } else if (req.query.prev_cursor) {
                // check if the pagination is valid
                if (!/^[0-9A-Z]{26}$/i.test(req.query.prev_cursor)) {
                    throw new CustomError({
                        message: 'Invalid prev_cursor',
                        status_code: 400,
                        error_code: 1086,
                        details: {}
                    });
                }

                // set the pagination
                default_pagination.cursor = req.query.prev_cursor;
                default_pagination.direction = 'prev';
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

                } else if (parseInt(req.query.limit) > default_pagination.limit) { // limit cannot be greater than default value
                    throw new CustomError({
                        message: `Limit cannot be more than ${default_pagination.limit}`,
                        status_code: 400,
                        error_code: 1085,
                        details: {}
                    });
                }

                default_pagination.limit = parseInt(req.query.limit);
            }

            // get list of video comment
            const results = await video_model.getListOfComment(
                target_id,
                default_fields,
                default_pagination,
                level,
                level === 1 ? 0 : target_exist.reply_count,
                user_feedback,
                req.access_token.account_id
            );

            // response back to the client
            res.status(200);
            res.json({
                success: true,
                data: results.comments,
                metadata: {
                    pagination: {
                        next_cursor: results.next_cursor,
                        prev_cursor: results.prev_cursor
                    },
                    limit: default_pagination.limit,
                    retrieved_count: results.comments.length,
                    total_count: results.comment_total_count
                }
            });

        } catch (error) {
            // pass the error to next middleware
            next(error);
        }
    }

    /**
     * Get a comment for a video.
     */
    static async getVideoComment(req, res, next) {
        try {
            // check if the video exist
            if (!await video_model.videoExist(req.params.video_id)) {
                throw new CustomError({
                    message: 'Video does not exist',
                    status_code: 404,
                    error_code: 1065,
                    details: {}
                });
            }

            const comment_id = req.query.comment_id;
            let level = 1;
            let user_feedback = false;
            let error_message = null;
            let default_fields;

            // check if the query level is provided
            if (req.query.level) {
                if (!/^[1-2]{1}$/.test(req.query.level)) {
                    error_message = 'Invalid level value';
                }

                level = parseInt(req.query.level);
            }

            // query "comment_id" must be provided
            if (!comment_id) {
                error_message = 'Query comment_id not provided';
            }

            // check if the query user_feedback is provided
            if (req.query.user_feedback) {
                if (!/^(true|false)$/.test(req.query.user_feedback)) {
                    error_message = 'Invalid user_feedback value';
                }

                user_feedback = req.query.user_feedback == 'true';
            }

            // check if the query was invalid
            if (error_message !== null) {
                throw new CustomError({
                    message: error_message,
                    status_code: 400,
                    error_code: 1085,
                    details: {}
                });
            }

            if (level == 1) {
                // default query fields
                default_fields = [
                    'comment_id',
                    'account',
                    'comment',
                    'reply_count',
                    'like_count',
                    'dislike_count',
                    'created_time',
                    'updated_time'
                ];

            } else { // level 2
                // default query fields
                default_fields = [
                    'comment_id',
                    'account',
                    'comment',
                    'like_count',
                    'dislike_count',
                    'created_time',
                    'updated_time'
                ];
            }

            if (req.query.fields) { // check if the fields is specified
                const request_fields = req.query.fields.split(',');

                // check if fields contains unknown field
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

            // get list of video comment
            const result = await video_model.getCommentById(
                comment_id,
                default_fields,
                user_feedback,
                req.access_token.account_id
            );

            // check if comment exist
            if (result == null) {
                // throw an error
                throw new CustomError({
                    message: 'Comment does not exist',
                    status_code: 404,
                    error_code: 1065,
                    details: {}
                });
            }

            // response back to the client
            res.status(200);
            res.json({
                success: true,
                data: result
            });

        } catch (error) {
            // pass the error to next middleware
            next(error);
        }
    }

    /**
     * Delete comment for a video.
     */
    static async deleteVideoComment(req, res, next) {
        try {
            // get video comment count
            const video = await video_model.getVideoById(
                req.params.video_id,
                ['comment_count']
            );

            // check if the video exist
            if (video == null) {
                throw new CustomError({
                    message: 'Video does not exist',
                    status_code: 404,
                    error_code: 1065,
                    details: {}
                });
            }

            const comment_id = req.query.comment_id;
            let level = 1;
            let error_message = null;

            // check if the query level is provided
            if (req.query.level) {
                if (!/^[1-2]{1}$/.test(req.query.level)) {
                    error_message = 'Invalid level value';
                }

                level = parseInt(req.query.level);
            }

            // query "comment_id" must be provided
            if (!comment_id) {
                error_message = 'Query comment_id not provided';
            }

            // check if the query was invalid
            if (error_message !== null) {
                throw new CustomError({
                    message: error_message,
                    status_code: 400,
                    error_code: 1085,
                    details: {}
                });
            }

            // Get the comment that will be deleted
            const comment = await video_model.getCommentById(
                comment_id, 
                ['parent_id', 'account_id']
            );

            // check if comment exist
            if (comment == null) {
                // throw an error
                throw new CustomError({
                    message: 'Comment does not exist',
                    status_code: 404,
                    error_code: 1065,
                    details: {}
                });
            }

            // check if the client can access this endpoints
            if (req.access_token.possession == 'own') {
                if (!(comment.account_id == req.access_token.account_id)) {
                    throw new CustomError({
                        message: 'Not authorized',
                        status_code: 403,
                        error_code: 1008,
                        details: {}
                    });
                }
            }

            // check the comment level
            if (level == 1) {
                // note that this delete all the replie(s) under it
                await Promise.all([
                    video_model.deleteVideoComment(comment_id, comment.parent_id), // delete the comment
                    video_model.removeCommentFeedback(utils.combineULIDs(ULID, comment.account_id, comment_id))
                ]);

            } else {
                await Promise.all([
                    video_model.deleteVideoSubcomment(comment_id, comment.parent_id), // delete the reply
                    video_model.removeCommentFeedback(utils.combineULIDs(ULID, comment.account_id, comment_id))
                ]);
            }
            
            // get video comment count
            let comment_count = await gRedisClient.get(`comment-count-${req.params.video_id}`);

            // check if the video comment count is not cached
            if (comment_count == null) {
                comment_count = video.comment_count - 1;

                // decrement video comment count by one
                [, comment_count] = await gRedisClient
                    .multi()
                    .set(`comment-count-${req.params.video_id}`, comment_count + 1, { EX: 60 * 10, NX: true })
                    .decr(`comment-count-${req.params.video_id}`)
                    .expire(`comment-count-${req.params.video_id}`, 60 * 10) // expire in 10 minutes
                    .exec();

            } else {
                // increment video comment count by one
                [comment_count,] = await gRedisClient
                    .multi()
                    .decr(`comment-count-${req.params.video_id}`)
                    .expire(`comment-count-${req.params.video_id}`, 60 * 10) // update the expiration to 10 minutes
                    .exec();
            }

            // push message to AWS MSK serverless
            const producer = kafka.producer();

            // producing
            try {
                await producer.connect();
                await producer.send({
                    topic: 'video-comment-count',
                    messages: [
                        {
                            value: JSON.stringify({
                                command: 'decrement',
                                video_id: req.params.video_id,
                                video_comment_count: comment_count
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

            // response back to the client
            res.status(200);
            res.json({
                success: true,
                message: 'Comment deleted successfully'
            });

        } catch (error) {
            // pass the error to next middleware
            next(error);
        }
    }

    /**
     * Create feedback for video's comment.
     */
    static async createCommentFeedback(req, res, next) {
        try {
            let comment_id = req.query.id;

            // Get comment data
            const comment = await video_model.getCommentById(
                comment_id, 
                ['like_count', 'dislike_count']
            );

            // check if comment exist
            if (comment == null) {
                // throw an error
                throw new CustomError({
                    message: 'Comment does not exist',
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
                .get(`feedback-${account_id}-${comment_id}`)
                .set(`feedback-${account_id}-${comment_id}`, req.body.type, { EX: 60 * 10 }) // expire in 10 minutes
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

            // check to fetch from the database (MySQL)
            if (cached_feedback == null) {
                // get user's feedback for a comment if exist
                feedback = await video_model.getUserFeedbackOfCommentById(
                    utils.combineULIDs(ULID, account_id, comment_id),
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

            const unset_feedback = req.body.type == 'like' ? 'dislike' : 'like';
            let feedback_count;

            // check if the user have like or dislike this comment before and decrement the count
            if (cached_feedback == unset_feedback || feedback !== null) {
                // check if is like feedback
                if (req.body.type == 'like') {
                    await Promise.all([
                        video_model.incrementLikeAndDecrementDislikeCountOfComment(comment_id),
                        video_model.updateCommentFeedback(
                            utils.combineULIDs(ULID, account_id, comment_id),
                            1
                        )
                    ]);

                    feedback_count = comment.like_count + 1;

                } else { // is dislike feedback
                    await Promise.all([
                        video_model.incrementDislikeAndDecrementLikeCountOfComment(comment_id),
                        video_model.updateCommentFeedback(
                            utils.combineULIDs(ULID, account_id, comment_id),
                            0
                        )
                    ]);

                    feedback_count = comment.dislike_count + 1;
                }

            } else { // user have not like or dislike this comment before
                // check if is like feedback
                if (req.body.type == 'like') {
                    await Promise.all([
                        video_model.incrementLikeCountOfComment(comment_id),
                        video_model.insertCommentFeedback(
                            utils.combineULIDs(ULID, account_id, comment_id),
                            account_id,
                            1
                        )
                    ]);

                    feedback_count = comment.like_count + 1;

                } else { // is dislike feedback
                    await Promise.all([
                        video_model.incrementDislikeCountOfComment(comment_id),
                        video_model.insertCommentFeedback(
                            utils.combineULIDs(ULID, account_id, comment_id),
                            account_id,
                            0
                        )
                    ]);

                    feedback_count = comment.dislike_count + 1;
                }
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

    /**
     * Get feedback for video's comment.
     */
    static async getCommentFeedback(req, res, next) {
        try {
            let feedback = {};
            let comment_id = req.query.id;

            // Get comment data
            const comment = await video_model.getCommentById(
                comment_id, 
                ['like_count', 'dislike_count']
            );

            // check if comment exist
            if (comment == null) {
                // throw an error
                throw new CustomError({
                    message: 'Comment does not exist',
                    status_code: 404,
                    error_code: 1065,
                    details: {}
                });
            }

            // set the feedbacks' count that will be returned
            feedback.like_count = comment.like_count;
            feedback.dislike_count = comment.dislike_count;

            // extract account ID
            const account_id = req.access_token.account_id;

            // get user's feedback
            let user_feedback = await gRedisClient.get(`feedback-${account_id}-${comment_id}`);

            // check to fetch from the database (OpenSearch)
            if (user_feedback == null) {
                // get user's feedback for a comment if exist
                user_feedback = await video_model.getUserFeedbackOfCommentById(
                    utils.combineULIDs(ULID, account_id, comment_id),
                    ['like_dislike']
                );

                // check if the user's feedback does not exist
                if (user_feedback == null) {
                    feedback.user_feedback = {
                        is_liked: false,
                        is_disliked: false
                    }

                    user_feedback = 'none';

                } else { // user's feedback does not exist
                    feedback.user_feedback = {
                        is_liked: user_feedback.like_dislike == 1 ? true : false,
                        is_disliked: user_feedback.like_dislike == 0 ? true : false
                    }

                    user_feedback = user_feedback.like_dislike == 1 ? 'like' : 'dislike';
                }

            } else { // user's feedback is cached
                if (user_feedback == 'none') {
                    feedback.user_feedback = {
                        is_liked: false,
                        is_disliked: false
                    }

                } else {
                    feedback.user_feedback = {
                        is_liked: user_feedback == 'like' ? true : false,
                        is_disliked: user_feedback == 'dislike' ? true : false
                    }
                }
            }

            // cache user's feedback
            await gRedisClient.set(
                `feedback-${account_id}-${comment_id}`, 
                user_feedback, 
                { EX: 60 * 10 }
            );

            // send response back to the client
            res.status(200);
            res.json({
                success: true,
                data: feedback
            });

        } catch (error) {
            // pass the error to next middleware
            next(error);
        }
    }

    /**
     * Remove feedback for video's comment.
     */
    static async removeCommentFeedback(req, res, next) {
        try {
            let comment_id = req.query.id;

            // Get comment data
            const comment = await video_model.getCommentById(
                comment_id, 
                ['like_count', 'dislike_count']
            );

            // check if comment exist
            if (comment == null) {
                // throw an error
                throw new CustomError({
                    message: 'Comment does not exist',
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
            let cached_feedback = await gRedisClient.get(`feedback-${account_id}-${comment_id}`);

            // check if the user's feedback have been removed
            if (cached_feedback == 'none') {
                throw new CustomError({
                    message: 'Feedback already removed',
                    status_code: 409,
                    error_code: 1066,
                    details: {}
                });
            }

            // check if the feedback already exist
            if (cached_feedback == null) {
                // get user's feedback for a comment if exist
                let feedback = await video_model.getUserFeedbackOfCommentById(
                    utils.combineULIDs(ULID, account_id, comment_id),
                    ['like_dislike']
                );

                // check if feedback exist
                if (feedback == null) {
                    throw new CustomError({
                        message: 'Feedback not found',
                        status_code: 404,
                        error_code: 1065,
                        details: {}
                    });
                }

                // set feedback
                cached_feedback = feedback.like_dislike == 1 ? 'like' : 'dislike';
            }

            // check if the feedback is different from the one you wanted to remove
            if (cached_feedback !== req.body.type) {
                throw new CustomError({
                    message: 'Invalid operation',
                    status_code: 400,
                    error_code: 1064,
                    details: {}
                });
            }

            // update the data in Redis (cache)
            await gRedisClient.set(`feedback-${account_id}-${comment_id}`, 'none', { EX: 60 * 10 });

            // check if the feedback is like
            if (req.body.type == 'like') {
                await Promise.all([
                    video_model.decrementLikeCountOfComment(comment_id),
                    video_model.removeCommentFeedback(utils.combineULIDs(ULID, account_id, comment_id))
                ]);

            } else { // feedback is dislike
                await Promise.all([
                    video_model.decrementDislikeCountOfComment(comment_id),
                    video_model.removeCommentFeedback(utils.combineULIDs(ULID, account_id, comment_id))
                ]);
            }

            // send response back to the client
            res.status(200);
            res.json({
                success: true,
                data: {
                    feedback_count: comment.like_count - 1
                }
            });

        } catch (error) {
            // pass the error to next middleware
            next(error);
        }
    }

    /**
     * Add user's feedback.
     */
    static createFeedback(req, res, next) {
        try {
            const supported_targets = [
                'video',
                'comment'
            ];

            let target = 'video';
            let error_message = null;

            // check if the query target is provided
            if (req.query.target) {
                if (!supported_targets.includes(req.query.target)) {
                    error_message = 'Invalid target value';
                }

                target = req.query.target;
            }

            // query "id" must be provided
            if (!req.query.id) {
                error_message = 'Query id not provided';
            }

            // check if the query was invalid
            if (error_message !== null) {
                throw new CustomError({
                    message: error_message,
                    status_code: 400,
                    error_code: 1085,
                    details: {}
                });
            }

            // add user's feedback to target
            if (target == 'video') {
                Controller.createVideoFeedback(req, res, next);

            } else { // comment
                Controller.createCommentFeedback(req, res, next);
            }

        } catch (error) {
            // pass the error to next middleware
            next(error);
        }
    }

    /**
     * Get user's feedback.
     */
    static getFeedback(req, res, next) {
        try {
            const supported_targets = [
                'video',
                'comment'
            ];

            let target = 'video';
            let error_message = null;

            // check if the query target is provided
            if (req.query.target) {
                if (!supported_targets.includes(req.query.target)) {
                    error_message = 'Invalid target value';
                }

                target = req.query.target;
            }

            // query "id" must be provided
            if (!req.query.id) {
                error_message = 'Query id not provided';
            }

            // check if the query was invalid
            if (error_message !== null) {
                throw new CustomError({
                    message: error_message,
                    status_code: 400,
                    error_code: 1085,
                    details: {}
                });
            }

            // add user's feedback to target
            if (target == 'video') {
                Controller.getVideoFeedback(req, res, next);

            } else { // comment
                Controller.getCommentFeedback(req, res, next);
            }

        } catch (error) {
            // pass the error to next middleware
            next(error);
        }
    }

    /**
     * Remove user's feedback.
     */
    static removeFeedback(req, res, next) {
        try {
            const supported_targets = [
                'video',
                'comment'
            ];

            let target = 'video';
            let error_message = null;

            // check if the query target is provided
            if (req.query.target) {
                if (!supported_targets.includes(req.query.target)) {
                    error_message = 'Invalid target value';
                }

                target = req.query.target;
            }

            // query "id" must be provided
            if (!req.query.id) {
                error_message = 'Query id not provided';
            }

            // check if the query was invalid
            if (error_message !== null) {
                throw new CustomError({
                    message: error_message,
                    status_code: 400,
                    error_code: 1085,
                    details: {}
                });
            }

            // add user's feedback to target
            if (target == 'video') {
                Controller.removeVideoFeedback(req, res, next);

            } else { // comment
                Controller.removeCommentFeedback(req, res, next);
            }

        } catch (error) {
            // pass the error to next middleware
            next(error);
        }
    }
}

// export the module
module.exports = Controller;