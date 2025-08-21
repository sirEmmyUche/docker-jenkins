const ffmpeg = require('fluent-ffmpeg');
const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');

// Ensure directory exists
function ensureDirSync(dir) {
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

async function transcodeToAudioHLS(inputPath, outputDir) {
    // Ensure the transcoded folder exists
    ensureDirSync(outputDir);

    const audioBitrates = [
        { name: '64k', bitrate: '64k' },
        { name: '128k', bitrate: '128k' },
        { name: '192k', bitrate: '192k' },
        { name: '256k', bitrate: '256k' },
    ];

    const masterPlaylist = [];
    const totalVariants = audioBitrates.length;
    const progressMap = {};

    for (const variant of audioBitrates) {
        const variantDir = path.join(outputDir, variant.name);
        ensureDirSync(variantDir);

        const outputFile = `${variantDir}/index.m3u8`;

        await new Promise((resolve, reject) => {
            ffmpeg(inputPath)
                .noVideo()
                .audioCodec('aac')
                .audioBitrate(variant.bitrate)
                .format('hls')
                .addOptions([
                    '-hls_time 10',
                    '-hls_list_size 0',
                    '-hls_segment_filename', `${variantDir}/segment_%03d.ts`
                ])
                .output(outputFile)
                .on('progress', (progress) => {
                    progressMap[variant.name] = progress.percent || 0;
                    const totalProgress = Object.values(progressMap).reduce((sum, p) => sum + p, 0);
                    const overallPercent = +(totalProgress / totalVariants).toFixed(2);
                    console.log('Audio transcoding percentage:', overallPercent);
                })
                .on('end', () => {
                    masterPlaylist.push({
                        bandwidth: parseInt(variant.bitrate) * 1000,
                        path: `${variant.name}/index.m3u8`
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
        return `#EXT-X-STREAM-INF:BANDWIDTH=${pl.bandwidth}\n${pl.path}`;
    }).join('\n');

    await fsp.writeFile(masterPath, '#EXTM3U\n' + masterContent);

    console.log(`Audio transcoding completed. Master playlist saved to ${masterPath}`);
    return { masterPath };
}

module.exports = transcodeToAudioHLS;

