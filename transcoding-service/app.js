const { kafkaEmitter, videoQueue } = require('./libraries/kafka');
const transcodeToHLS = require('./libraries/transcoder');
const { minioClient, uploadToMinIO } = require('./libraries/minio');
const fs = require('fs');
const path = require('path');
const { saveMetadataToOpenSearch} = require('./libraries/opensearch');

const DOWNLOAD_DIR = path.join(__dirname, 'downloads');

// Ensure download directory exists
if (!fs.existsSync(DOWNLOAD_DIR)) {
    fs.mkdirSync(DOWNLOAD_DIR);
}

const walkDir = (dir) => {
    let results = [];
    const list = fs.readdirSync(dir);

    list.forEach((file) => {
        const filePath = path.join(dir, file);
        const stat = fs.statSync(filePath);
        if (stat && stat.isDirectory()) {
            results = results.concat(walkDir(filePath));
        } else {
            results.push(filePath);
        }
    });

    return results;
};



// Function to delete files from both MinIO and the local filesystem
function deleteFiles(filePath, bucketName, video_id) {
    try {
        // Delete from local filesystem
        if (fs.existsSync(filePath)) {
            const stats = fs.statSync(filePath);
            if (stats.isDirectory()) {
                fs.rmSync(filePath, { recursive: true, force: true }); // Delete folder and its contents
                console.log(`Deleted folder: ${filePath}`);
            } else {
                fs.unlinkSync(filePath);
                console.log(`Deleted file: ${filePath}`);
            }
        }
      
        // Delete from MinIO if we have a valid bucket and identifier
        if (bucketName && video_id) {
            minioClient.removeObject(bucketName, video_id, (err) => {
                if (err) {
                    console.error(`Error deleting file from MinIO: ${err.message}`);
                } else {
                    console.log(`Deleted file from MinIO: ${video_id}`);
                }
            });
        }
    } catch (error) {
        console.error(`Error deleting file ${filePath}: ${error.message}`);
    }
}

async function handlePostTranscodingTasks(videoData, transcodedFilesPath) {
    try {
         // 1. Upload the transcoded HLS video files to MinIO
        const videoId = videoData.video_id;
        const transcodedPath = path.join(transcodedFilesPath, videoId);

        const filesToUpload = walkDir(transcodedPath);

        // Upload each file to MinIO
        for (const filePath of filesToUpload){
            const relativePath = path.relative(transcodedFilesPath, filePath); // e.g. uuid/360p/index.m3u8
            await uploadToMinIO(videoData.bucketName,filePath, relativePath);
            
        }

        // 2. Store metadata in OpenSearch
        const { indexName, bucketName, ...rest } = videoData;
        const metadata = {
        ...rest,
        transcoded: true,
        transcoded_video_path: `${videoData.video_id}/master.m3u8`,
        thumbnail_path:`${videoData.video_id}/thumbnail.jpg`,
        created_at: Date.now(),
        };
        
        const INDEX_NAME = videoData.indexName;
    
        await saveMetadataToOpenSearch({INDEX_NAME, metadata});

        // 3. Delete the original and transcoded files from both MinIO and local storage respectively
        // Delete the transcoded folder from local storage
        deleteFiles(path.join(transcodedFilesPath, videoId), null, null);

        // Optionally, delete the initial download file
        const originalFilePath = path.join(DOWNLOAD_DIR, videoData.filename);
        deleteFiles(originalFilePath, videoData.bucketName, videoData.video_id);

        console.log(`Transcoding and cleanup complete for video: ${videoData.video_id}`);
    } catch (error) {
        console.error(`Error handling post-transcoding tasks: ${error.message}`);
    }
}

async function processVideoQueue() {
    while (videoQueue.length > 0) {
        let videoData = null; // <-- define outside
        try {

            const videoData = videoQueue.shift(); // Get the first video from queue

            const filePath = path.join(DOWNLOAD_DIR, videoData.filename);    
            
            // Download video from MinIO
            await minioClient.fGetObject(videoData.bucketName, videoData.video_id, filePath);
            // console.log(`Downloading video: ${videoData.filename}`);

            //NB: the file is downloaded and saved within the docker container /usr/src/app/downloads
            // console.log(`Video downloaded to ${filePath}`);

            // Define output transcoded path
            const transcodedPath = path.join('/usr/src/app/transcoded', videoData.video_id); // /usr/src/app/transcoded/<video_id>

            // Trigger transcoding separately
            await transcodeToHLS(filePath, transcodedPath);

            // After transcoding, handle the post-transcoding tasks (upload, save metadata, delete files)
            await handlePostTranscodingTasks(videoData, '/usr/src/app/transcoded');
            
        } catch (error) {
            console.error(`Error processing video: ${error.message}`);
            if(videoData){
                // Cleanup the files in case of error (delete from MinIO and local)
                const originalFilePath = path.join(DOWNLOAD_DIR, videoData.filename);
                deleteFiles(originalFilePath, videoData.bucketName, videoData.video_id);
                console.log(`Error during transcoding for video: ${videoData.video_id}. Deleted files from MinIO and local storage.`);
            }
        }
    }
}

// Run the queue processor every 5 seconds
setInterval(processVideoQueue, 5000);
