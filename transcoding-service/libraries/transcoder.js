const ffmpeg = require('fluent-ffmpeg');
const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');
const config = require('../config.json');

// Ensure directory exists
function ensureDirSync(dir) {
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

async function transcodeToHLS(inputPath, outputDir) {
    // Ensure the transcoded folder exists
    ensureDirSync(outputDir);

    // Generate thumbnail
    const thumbnailPath = path.join(outputDir, 'thumbnail.jpg');
    await new Promise((resolve, reject) => {
        ffmpeg(inputPath)
            .on('end', () => {
                console.log('Thumbnail generated at', thumbnailPath);
                resolve();
            })
            .on('error', reject)
            .screenshots({
                timestamps: ['10%'],
                filename: 'thumbnail.jpg',
                folder: outputDir,
                size: '640x360'
            });
    });

    const resolutions = [
        { name: '360p', width: 640, height: 360, bitrate: '800k' },
        { name: '480p', width: 854, height: 480, bitrate: '1400k' },
        { name: '720p', width: 1280, height: 720, bitrate: '2800k' },
        { name: '1080p', width: 1920, height: 1080, bitrate: '6M' },
    ];

    const masterPlaylist = [];
    const totalResolutions = resolutions.length;
    const progressMap = {}; // Track progress for each resolution

    for (const res of resolutions) {
        const variantDir = path.join(outputDir, res.name);
        ensureDirSync(variantDir);

        const outputFile = `${variantDir}/index.m3u8`;

        await new Promise((resolve, reject) => {
            ffmpeg(inputPath)
                .videoCodec('libx264')
                .audioCodec('aac')
                .format('hls')
                .addOptions([
                    `-vf scale=${res.width}:${res.height}`,
                    `-b:v ${res.bitrate}`,
                    '-hls_time 30',
                    '-hls_list_size 0',
                    '-hls_segment_filename', `${variantDir}/segment_%03d.ts`
                ])
                .output(outputFile)
                .on('progress', (progress) => {
                    progressMap[res.name] = progress.percent || 0;

                    const totalProgress = Object.values(progressMap).reduce((sum, p) => sum + p, 0);
                    const overallPercent = +(totalProgress / totalResolutions).toFixed(2);
                    console.log('Transcoding-percentage:', overallPercent);
                })
                .on('end', () => {
                    masterPlaylist.push({
                        resolution: `${res.width}x${res.height}`,
                        bandwidth: parseInt(res.bitrate) * 1000,
                        path: `${res.name}/index.m3u8`
                    });
                    resolve();
                })
                .on('error', reject)
                .run();
        });
    }

    // Create the master playlist
    const masterPath = path.join(outputDir, 'master.m3u8');
    const masterContent = masterPlaylist.map(pl => {
        return `#EXT-X-STREAM-INF:BANDWIDTH=${pl.bandwidth},RESOLUTION=${pl.resolution}\n${pl.path}`;
    }).join('\n');

    await fsp.writeFile(masterPath, '#EXTM3U\n' + masterContent);

    console.log(`Transcoding completed. Master playlist saved to ${masterPath}`);
    return { masterPath, thumbnailPath };
}

module.exports = transcodeToHLS;
