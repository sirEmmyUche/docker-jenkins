const express = require('express');
const router = express.Router();
const { CustomError } = require('../../libraries/custom_errors');
const compression = require('compression');
const rate_limit = require('express-rate-limit');
const RedisStore = require('rate-limit-redis');
const auth = require('../../middlewares/auth');
const verify_access_token = require('../../middlewares/verify_access_token');
const account = require('../../controllers/account');
const video = require('../../controllers/video');
const music  = require('../../controllers/music');
const live_stream = require('../../controllers/live_stream');
const authenticate_access = require('../../middlewares/authenticate_access');
const handle_me_id = require('../../middlewares/handle_me_id');
const payment = require('../../controllers/payment')
const {fileUpload} = require('../../middlewares/use_multer')

// create API rate limiter
const api_limiter = rate_limit({
    // rate limit configuration
    windowMs: gConfig.rate_limit.time_window * 1000,
    max: gConfig.rate_limit.tokens,
    standardHeaders: true, // send standard rate limit headers
    legacyHeaders: false, // send legacy rate limit headers

    //store rate limit information in REDIS
    // store: new RedisStore({
    //     sendCommand: (...args) => {
    //         return gRedisClient.sendCommand(args);
    //     }
    // })
});


// compress the response
router.use(compression({
    level: -1, // default compression. It set the compression level to 6
    threshold: 1 * 1024, // 1kB of response data before considering compression
    filter: (req, res) => {
        // check to not compress responses
        if (req.headers['x-no-compression'] || gConfig.COMPRESS_SERVER_RESPONSE == 'OFF') {
            return false;
        }

        // fallback to standard compression
        return compression.filter(req, res);
    }
}));

// parse JSON data
router.use(express.json());

// parse application/x-www-form-urlencoded
router.use(express.urlencoded({extended: false}));

// router.use("/public", express.static('public'));

//upload-transcode-video // Note, this is not to be done here, use a micro service

// create an account
// hits oauth2/token requires 
// grant_type (
//client_credentials)
// as body which is client credentials


// OAuth 2.0 authentication endpoint
router.post(
    '/oauth2/token', 
    api_limiter, // rate limit request
    auth.token
);

// router.post(
//     '/login', 
//     api_limiter, // rate limit request
//     // verify_access_token.jsonWebToken,
//     auth.login
// );

//payment
router.post(
    '/pay-with-paystack',
    verify_access_token.jsonWebToken,
    auth.authentication,
    payment.initializePaymentWithPaystack,
)

// request for account password reset
router.post(
    '/request-password-reset',
    api_limiter, // rate limit request
    verify_access_token.jsonWebToken, // verify access token
    authenticate_access('password', 'reset'), // authenticate access
    account.requestPasswordReset // request for account password reset
);

// reset account password
router.post(
    '/reset-password',
    api_limiter, // rate limit request
    verify_access_token.jsonWebToken, // verify access token
    authenticate_access('password', 'reset'), // authenticate access
    account.resetPassword // reset account password
);

// create an account
router.post(
    '/accounts',
    api_limiter, // rate limit request
    verify_access_token.jsonWebToken, // verify access token
    authenticate_access('account', 'create'), // authenticate access
    account.createAccount // create an account
);

// delete an account. This endpoint is meant for development. Should be deleted once done.
// router.delete(
//     '/accounts/:account_id',
//     api_limiter, // rate limit request
//     verify_access_token.jsonWebToken, // verify access token
//     account.deleteAccount
// );

// get all the account
router.get(
    '/accounts',
    api_limiter, // rate limit request
    verify_access_token.jsonWebToken, // verify access token
    authenticate_access('account', 'read'), // authenticate access
    account.getAccounts
);

// get user's account
router.get(
    '/accounts/:account_id',
    api_limiter, // rate limit request
    verify_access_token.jsonWebToken, // verify access token
    handle_me_id('account_id'),
    authenticate_access('account', 'read'), // authenticate access
    account.getAccount
);

// Update user's account
router.patch(
    '/accounts/:account_id',
    api_limiter, // rate limit request
    verify_access_token.jsonWebToken, // verify access token
    handle_me_id('account_id'),
    authenticate_access('account', 'update'), // authenticate access
    account.updateAccount
);

// request for account phone number verification
router.post(
    '/accounts/:account_id/phone-number-verification',
    api_limiter, // rate limit request
    verify_access_token.jsonWebToken, // verify access token
    handle_me_id('account_id'),
    authenticate_access('account', 'verify'), // authenticate access
    account.requestPhoneNumberVerification // request for account phone number verification
);

// verify account phone number
router.post(
    '/accounts/:account_id/verify-phone-number',
    api_limiter, // rate limit request
    verify_access_token.jsonWebToken, // verify access token
    handle_me_id('account_id'),
    authenticate_access('account', 'verify'), // authenticate access
    account.verifyPhoneNumber // verify account phone number
);

// request for account email verification
router.post(
    '/accounts/:account_id/email-verification',
    api_limiter, // rate limit request
    verify_access_token.jsonWebToken, // verify access token
    handle_me_id('account_id'),
    authenticate_access('account', 'verify'), // authenticate access
    account.requestEmailVerification // request for account email verification
);

// verify account email
router.post(
    '/accounts/:account_id/verify-email',
    api_limiter, // rate limit request
    verify_access_token.jsonWebToken, // verify access token
    handle_me_id('account_id'),
    authenticate_access('account', 'verify'), // authenticate access
    account.verifyEmail // verify account email
);

// get account's verification status
router.get(
    '/accounts/:account_id/verification-status',
    api_limiter, // rate limit request
    verify_access_token.jsonWebToken, // verify access token
    handle_me_id('account_id'),
    authenticate_access('account', 'read'), // authenticate access
    account.verificationStatus
);

// upload account profile picture
// router.post(
//     '/accounts/:account_id/profile-picture',
//     api_limiter, // rate limit request
//     verify_access_token.jsonWebToken, // verify access token
//     handle_me_id('account_id'),
//     authenticate_access('account', 'update'), // authenticate access
//     account.uploadProfilePicture // upload account profile picture
// );

// change account password
router.post(
    '/accounts/:account_id/change-password',
    api_limiter, // rate limit request
    verify_access_token.jsonWebToken, // verify access token
    handle_me_id('account_id'),
    authenticate_access('password', 'update'), // authenticate access
    account.changePassword // change account password
);

//audios

router.get(
    '/music-categories',
    api_limiter,
    verify_access_token.jsonWebToken,
    handle_me_id('account_id'),
    authenticate_access('music','read'), // how to define the resource pay attention here , look into authenticate_access function
    music.getAudioCategories
);

router.post(
    '/upload-audio',
    api_limiter,
    verify_access_token.jsonWebToken,
    handle_me_id('account_id'),
    authenticate_access('music','write'),
    fileUpload,
    music.createAudio
)
//initiate multipart upload and create presigned URL to upload audio to AWS S3 bucket
router.post(
    '/music/:audio_id/upload-urls',
    api_limiter,
    verify_access_token.jsonWebToken,
    authenticate_access('music','upload'),
    music.initiateMultipartUpload
)

router.put(
    '/music/:audio_id/',
    api_limiter,
    verify_access_token.jsonWebToken,
    authenticate_access('music','upload'),
    music.completeMultipartUpload
)

router.get(
    '/music/:audio_id/transcoding-status',
    api_limiter,
    verify_access_token.jsonWebToken,
    authenticate_access('music','read'),
    music.transcodeStatus
)

router.put(
    '/music/:audio_id/complete-upload',
    api_limiter,
    verify_access_token.jsonWebToken,
    authenticate_access('music','write'),
    music.setAudioDetails
)

router.get(
    '/music/:audio_id',
    api_limiter, // rate limit request
    verify_access_token.jsonWebToken, // verify access token
    authenticate_access('music', 'read'), // authenticate access
    music.getAudioById // get audio
)

router.post(
    "/music/:audio_id/publish",
    api_limiter,
    verify_access_token.jsonWebToken,
    authenticate_access('music', 'write'), 
    music.publishAudios
)

router.get(
    "/music",
    api_limiter,
    verify_access_token.jsonWebToken,
    authenticate_access('music', 'read'),
    music.getAudios
)

router.get('/music/:audio_id/hls/*', 
    verify_access_token.jsonWebToken,
    authenticate_access('music', 'read'),
    music.streamAudio
);

// add view for an audio
router.post(
    '/music/:audio_id/views',
    api_limiter, // rate limit request
    verify_access_token.jsonWebToken, // verify access token
    authenticate_access('music', 'write'), // authenticate access
    music.addView
);

// videos

// router.get(
//     '/videos/:id/stream',
//     verify_access_token.jsonWebToken,
//     auth.authentication, 
//     video.streamVideos,
// )

router.get('/videos/:id/hls/*', 
    verify_access_token.jsonWebToken,
    authenticate_access('video', 'read'),
    // auth.authentication,
    video.proxyHLS
);

router.get('/short-videos/:id/hls/*', 
    verify_access_token.jsonWebToken,
    authenticate_access('video', 'read'),
    // auth.authentication,
    video.proxyShortHLS
);


router.get(
    '/search-videos',
    verify_access_token.jsonWebToken,
    authenticate_access('video', 'read'),
    // auth.authentication, 
    video.searchVideo,
)


router.get( // get all videos endpoint
    '/groovvee-videos',
    verify_access_token.jsonWebToken,
    authenticate_access('video', 'read'),
    video.getVideos
    
)

router.get( // get video by id endpoint
    '/video/:id',
    verify_access_token.jsonWebToken,
    authenticate_access('video', 'read'),
    // auth.authentication,
    video.getVideoById
)

router.post( //upload short video endpoint
    '/upload-short-vidoes',
    verify_access_token.jsonWebToken,
    // auth.authentication,
    authenticate_access('video', 'write'),
    fileUpload,
    video.ValidateShortVideo,
    video.uploadShortVideo,
)

router.post( // upload videos endpoint
    '/upload-videos',
    verify_access_token.jsonWebToken,
    authenticate_access('video', 'write'),
    // auth.authentication,
    fileUpload,
    video.ValidateVideo,
    video.uploadVideo,
)

router.get( // get all short videos endpoint
    '/groovvee-short-videos',
    verify_access_token.jsonWebToken,
    authenticate_access('video', 'read'),
    // auth.authentication, 
    video.getAllShortVideos,
)

router.get( // get short video by id endpoint
    '/short-video/:id',
    verify_access_token.jsonWebToken,
    authenticate_access('video', 'read'),
    // auth.authentication, 
    video.getShortVidById
)

router.delete(
    '/delete-video',
    verify_access_token.jsonWebToken,
    authenticate_access('video', 'read'),
    // auth.authentication, 
    video.deleteVideoById
)

router.delete(
    '/delete-short-video',
    verify_access_token.jsonWebToken,
    authenticate_access('video', 'read'), 
    video.deleteShortVideoById
)

//

// router.get(
//     '/video-categories',
//     api_limiter, // rate limit request
//     verify_access_token.jsonWebToken, // verify access token
//     authenticate_access('video', 'read'), // authenticate access
//     video.getVideoCategories
// );

// create a video
// router.post(
//     '/videos',
//     api_limiter, // rate limit request
//     verify_access_token.jsonWebToken, // verify access token
//     authenticate_access('video', 'write'), // authenticate access
//     video.createVideo
// );

// initiate multipart upload and create presigned URL to upload video to AWS S3 bucket
// router.post(
//     '/videos/:video_id/upload-urls',
//     api_limiter, // rate limit request
//     verify_access_token.jsonWebToken, // verify access token
//     authenticate_access('video', 'upload'), // authenticate access
//     video.initiateMultipartUpload
// );

// complete the initiated multipart upload to AWS S3 bucket
// router.post(
//     '/videos/:video_id/complete-upload',
//     api_limiter, // rate limit request
//     verify_access_token.jsonWebToken, // verify access token
//     authenticate_access('video', 'upload'), // authenticate access
//     video.completeMultipartUpload
// );

// get the uploaded video transcode process information
// router.get(
//     '/videos/:video_id/transcoding-status',
//     api_limiter, // rate limit request
//     verify_access_token.jsonWebToken, // verify access token
//     authenticate_access('video', 'read'), // authenticate access
//     video.transcodeStatus
// );

// set the uploaded video's attributes and snipet
// router.put(
//     '/videos/:video_id',
//     api_limiter, // rate limit request
//     verify_access_token.jsonWebToken, // verify access token
//     authenticate_access('video', 'write'), // authenticate access
//     video.setVideoDetails
// );

// publish a video
// router.post(
//     '/videos/:video_id/publish',
//     api_limiter, // rate limit request
//     verify_access_token.jsonWebToken, // verify access token
//     authenticate_access('video', 'write'), // authenticate access
//     video.publishVideos
// );

// get a video by ID
// router.get(
//     '/videos/:video_id',
//     api_limiter, // rate limit request
//     verify_access_token.jsonWebToken, // verify access token
//     authenticate_access('video', 'read'), // authenticate access
//     video.getVideoById // get videos
// );

// search for videos
// router.get(
//     '/videos',
//     api_limiter, // rate limit request
//     verify_access_token.jsonWebToken, // verify access token
//     authenticate_access('video', 'read'), // authenticate access
//     video.getVideos // get videos
// );

// add view for a video
// router.post(
//     '/videos/:video_id/views',
//     api_limiter, // rate limit request
//     verify_access_token.jsonWebToken, // verify access token
//     authenticate_access('video', 'write'), // authenticate access
//     video.addView
// );

// get video view count
// router.get(
//     '/videos/:video_id/view-count',
//     api_limiter, // rate limit request
//     verify_access_token.jsonWebToken, // verify access token
//     authenticate_access('video', 'read'), // authenticate access
//     video.getViewCount
// );

// upload video thumbnail
// router.post(
//     '/videos/:video_id/thumbnails',
//     api_limiter, // rate limit request
//     verify_access_token.jsonWebToken, // verify access token
//     authenticate_access('video', 'upload'), // authenticate access
//     video.uploadVideoThumbnail
// );

// select a thumbnail for a video
// router.post(
//     '/videos/:video_id/thumbnails/:thumbnail_id/select',
//     api_limiter, // rate limit request
//     verify_access_token.jsonWebToken, // verify access token
//     authenticate_access('video', 'write'), // authenticate access
//     video.selectVideoThumbnail
// );

// get all the uploaded thumbnails for a video
// router.get(
//     '/videos/:video_id/thumbnails',
//     api_limiter, // rate limit request
//     verify_access_token.jsonWebToken, // verify access token
//     authenticate_access('video', 'read'), // authenticate access
//     video.getVideoThumbnails
// );

// delete unselected thumbnail of a video
// router.delete(
//     '/videos/:video_id/thumbnails/:thumbnail_id',
//     api_limiter, // rate limit request
//     verify_access_token.jsonWebToken, // verify access token
//     authenticate_access('video', 'write'), // authenticate access
//     video.removeVideoThumbnail
// );

// create a comment for a video
// router.post(
//     '/videos/:video_id/comments',
//     api_limiter, // rate limit request
//     verify_access_token.jsonWebToken, // verify access token
//     authenticate_access('video', 'write'), // authenticate access
//     video.createVideoComment
// );

// get all the comment for a video
// router.get(
//     '/videos/:video_id/comments',
//     api_limiter, // rate limit request
//     verify_access_token.jsonWebToken, // verify access token
//     authenticate_access('video', 'read'), // authenticate access
//     video.getVideoComments
// );

// get a comment for a video
// router.get(
//     '/videos/:video_id/comment',
//     api_limiter, // rate limit request
//     verify_access_token.jsonWebToken, // verify access token
//     authenticate_access('video', 'read'), // authenticate access
//     video.getVideoComment
// );

// delete comment for a video
// router.delete(
//     '/videos/:video_id/comment',
//     api_limiter, // rate limit request
//     verify_access_token.jsonWebToken, // verify access token
//     authenticate_access('video', 'write'), // authenticate access
//     video.deleteVideoComment
// );

// add user's feedback
// router.post(
//     '/video-feedback',
//     api_limiter, // rate limit request
//     verify_access_token.jsonWebToken, // verify access token
//     authenticate_access('feedback', 'write'), // authenticate access
//     video.createFeedback
// );

// get user's feedback
// router.get(
//     '/video-feedback',
//     api_limiter, // rate limit request
//     verify_access_token.jsonWebToken, // verify access token
//     authenticate_access('feedback', 'read'), // authenticate access
//     video.getFeedback
// );

// remove user's feedback
// router.delete(
//     '/video-feedback',
//     api_limiter, // rate limit request
//     verify_access_token.jsonWebToken, // verify access token
//     authenticate_access('feedback', 'write'), // authenticate access
//     video.removeFeedback
// );

// create live stream
router.post(
    '/live-streams',
    api_limiter, // rate limit request
    verify_access_token.jsonWebToken, // verify access token
    authenticate_access('livestream', 'create'), // authenticate access
    live_stream.createLiveStream
);

// update live stream
router.put(
    '/live-streams/:stream_id/settings',
    api_limiter, // rate limit request
    verify_access_token.jsonWebToken, // verify access token
    authenticate_access('livestream', 'update'), // authenticate access
    live_stream.updateLiveStreamSettings
);

// get current live stream settings
router.get(
    '/live-streams/:stream_id/settings',
    api_limiter, // rate limit request
    verify_access_token.jsonWebToken, // verify access token
    authenticate_access('livestream', 'read'), // authenticate access
    live_stream.getLiveStreamSettings
);

// get server ingest endpoint
router.get(
    '/live-streams/:stream_id/ingest-endpoint',
    api_limiter, // rate limit request
    verify_access_token.jsonWebToken, // verify access token
    authenticate_access('livestream', 'read'), // authenticate access
    live_stream.getLiveStreamIngestEndpoint
);

// Live Stream Chat Routes
router.post(
    '/live-streams/:stream_id/chat',
    api_limiter,
    verify_access_token.jsonWebToken,
    authenticate_access('livestream', 'write'),
    live_stream.sendChatMessage
);

router.get(
    '/live-streams/:stream_id/chat',
    api_limiter,
    verify_access_token.jsonWebToken,
    authenticate_access('livestream', 'read'),
    live_stream.getChatMessages
);

router.post(
    '/live-streams/:stream_id/chat/ban/:user_id',
    api_limiter,
    verify_access_token.jsonWebToken,
    authenticate_access('livestream', 'moderate'),
    live_stream.banUserFromChat
);

// Live Stream Like Routes
router.post(
    '/live-streams/:stream_id/like',
    api_limiter,
    verify_access_token.jsonWebToken,
    authenticate_access('livestream', 'write'),
    live_stream.addLike
);

router.delete(
    '/live-streams/:stream_id/like',
    api_limiter,
    verify_access_token.jsonWebToken,
    authenticate_access('livestream', 'write'),
    live_stream.removeLike
);

router.get(
    '/live-streams/:stream_id/likes',
    api_limiter,
    verify_access_token.jsonWebToken,
    authenticate_access('livestream', 'read'),
    live_stream.getLikeCount
);

// Get all interests for a user
router.get(
    '/accounts/:account_id/interests',
    api_limiter, // rate limit request
    verify_access_token.jsonWebToken, // verify access token
    handle_me_id('account_id'), // Ensure the request is for the correct account
    authenticate_access('interest', 'read'), // authenticate access
    account.getInterests // Call the method in the account controller
);

// Add a new interest for a user
router.post(
    '/accounts/:account_id/interests',
    api_limiter, // rate limit request
    verify_access_token.jsonWebToken, // verify access token
    handle_me_id('account_id'), // Ensure the request is for the correct account
    authenticate_access('interest', 'write'), // authenticate access
    account.addInterest // Call the method in the account controller
);

// middleware for handling errors
router.use((error, req, res, next) => {
    console.log("Error occured",error)
    if (error instanceof CustomError) {
        // log the error that occured
        if (error.log_error) {
            gLogger.log('error', error.message);
        }
        // send error message to client
        res.status(error.status_code);
        res.json({
            success: false,
            error: {
                code: error.error_code, 
                message: error.message,
                details: error.details
            }
        });

    } else { // instanceof Error
        // log the error that occured
        gLogger.log('error', error.message, {stack: error.stack});

        res.status(500);
        res.json({
            success: false,
            error: {
                code: 1901, 
                message: 'Internal error occured',
                details: {}
            }
        });
    }

    return;
});

// export the module
module.exports = router;