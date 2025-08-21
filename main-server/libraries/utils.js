/**
 * Utility functions for the application.
 */

const crypto = require('crypto');

class Utilities {
    /**
     * Convert a string to title case.
     * 
     * @param {string} text Text.
     * @returns {string}
    */
    static titleCaseText(text) {
        return text.toLowerCase().replace(/\b\w/g, c => {
            return c.toUpperCase();
        });
    }

    /**
     * Validate API's query fields.
     * 
     * @param {string} supported_fields Default fields.
     * @param {string} validate_fields Fields client want to retrieve.
     * 
     * @returns {boolean}
     */
    static validateAPIQueryFields(supported_fields, validate_fields) {
        // check if field contains invalid field
        for (let i = 0; i < validate_fields.length; i++) {
            if (!supported_fields.find(value => validate_fields[i] == value)) {
                return false;
            }
        }

        return true;
    }

    // encrypt pass in text
    static encrypt(text) {
        const iv = crypto.randomBytes(16);
        const cipher = crypto.createCipheriv('aes-256-ctr', gConfig.ENCRYPT_SECRET_KEY, iv);
        const encrypted = Buffer.concat([cipher.update(text), cipher.final()]);

        return {
            iv: iv.toString('hex'),
            content: encrypted.toString('hex')
        };
    }

    // decrypt encrypted text
    static decrypt(hash) {
        const decipher = crypto.createDecipheriv('aes-256-ctr', gConfig.ENCRYPT_SECRET_KEY, Buffer.from(hash.iv, 'hex'));
        const decrypted = Buffer.concat([decipher.update(Buffer.from(hash.content, 'hex')), decipher.final()]);

        return decrypted.toString();
    }

    /**
     * Combined two ULIDs into one unique ULID.
     * 
     * @param {string} ulid ULID library.
     * @param {string} first_ulid 
     * @param {string} second_ulid 
     * @returns {string}
     */
    static combineULIDs(ulid, first_ulid, second_ulid) {
        // extract timestamp and randomness sections from each ULID
        const timestamp_1 = first_ulid.slice(0, 10);
        const randomness_1 = first_ulid.slice(10);
      
        const timestamp_2 = second_ulid.slice(0, 10);
        const randomness_2 = second_ulid.slice(10);

        // select the most recent timestamp
        const selected_timestamp = ulid.decodeTime(first_ulid) > ulid.decodeTime(second_ulid) ? timestamp_1 : timestamp_2;
      
        // combine randomness
        const combined_randomness = randomness_1.slice(0, 8) + randomness_2.slice(0, 8);
      
        // construct the new ULID by concatenating timestamp and randomness
        return `${selected_timestamp}${combined_randomness}`;
    }

    /**
     * Convert pass `me` ID to real ID.
     * 
     * @param {string} me_id ID to transform.
     * @param {string} normal_id ID you want `me` to be transform to.
     * @returns {string}
     */
    static transformMeId(me_id, normal_id) {
        if (me_id == 'me') {
            return normal_id;
        }

        return me_id;
    }

    /**
     * Get the required bitrate to stream the media.
     * 
     * @param {string} codec 
     * @param {string} resolution 
     * @param {number} frame_rate 
     * @returns {string}
     */
    static streamBitrate(codec, resolution = '1920x1080', frame_rate = 30) {
        const stream_bitrate = {
            'h264': {
                '2560x1440': {
                    '30': '6000 Kbps',
                    '60': '9000 Kbps'
                },
                '1920x1080': {
                    '30': '4000 Kbps',
                    '60': '6000 Kbps'
                },
                '1280x720': {
                    '30': '2500 Kbps',
                    '60': '4000 Kbps'
                },
                '848x480': {
                    '30': '2500 Kbps',
                    '60': '2500 Kbps'
                },
                '640x360': {
                    '30': '1250 Kbps',
                    '60': '1250 Kbps'
                }
            }
        }

        return stream_bitrate[codec][resolution][String(frame_rate)];
    }

    /**
     * Generate a cryptographically secure hexadecimal passphrase.
     * 
     * @param {number} length The desired length of the passphrase (number of hexadecimal characters).
     * @returns {string} The generated hexadecimal passphrase.
     */
    static generatePassphrase(length) {
        // Ensure the length is even because each byte translates to two hex characters
        if (length % 2 !== 0) {
            throw new Error('Length must be an even number');
        }

        // Generate random bytes
        const bytes = crypto.randomBytes(length / 2);

        // Convert the bytes to a hexadecimal string
        return bytes.toString('hex');
    }
}

// export utility functions
module.exports = Utilities;