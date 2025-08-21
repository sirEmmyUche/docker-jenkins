require('dotenv').config();
const Minio = require('minio');

const minioClient = new Minio.Client({
    endPoint: process.env.MINIO_ENDPOINT || 'localhost',
    port: parseInt(process.env.MINIO_PORT) || 9000,
    useSSL: false,
    accessKey: process.env.MINIO_ACCESS_KEY, //process.env.MINIO_ACCESS_KEY,
    secretKey: process.env.MINIO_SECRET_KEY//process.env.MINIO_SECRET_KEY,
});

async function uploadToMinIO(bucketName,filePath, minioPath) {
    try {
        await minioClient.fPutObject(bucketName, minioPath, filePath);
        console.log(`Uploaded ${filePath} to MinIO as ${minioPath}`);
    } catch (error) {
        console.error(`Error uploading ${filePath} to MinIO: ${error.message}`);
    }
}

module.exports = {minioClient,uploadToMinIO};