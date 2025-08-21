const { Client } = require('@opensearch-project/opensearch');

// OpenSearch client setup (replace with your actual credentials and server details)
const client = new Client({
    node: 'http://opensearch:9200',
});


const MAX_RETRIES = 3; // Define the maximum number of retry attempts
const INITIAL_RETRY_DELAY = 1000; // Initial delay in milliseconds (1 second)

// Ensure index exists before saving metadata
async function ensureIndexExists(INDEX_NAME) {
    const exists = await client.indices.exists({ index: INDEX_NAME });
    if (!exists.body) {
        await client.indices.create({
            index: INDEX_NAME,
            body: {
                mappings: {
                    dynamic: true // Allows flexible schema (new fields can be added anytime)
                }
            }
        });
    }
}

// Save metadata to OpenSearch
async function saveMetadataToOpenSearch({ INDEX_NAME, metadata }, retryCount = 0) {
    try {
        await ensureIndexExists(INDEX_NAME);
        const response = await client.index({
            index: INDEX_NAME,
            body: metadata
        });
        if (response) {
            return response
            // console.log('opensearch response:', response);
        }
        console.log('No response from opensearch');
        // return response; // Indicate success
    } catch (error) {
        console.error(error)
        console.error(`Error saving metadata to OpenSearch (Attempt ${retryCount + 1}): ${error.message}`);

        const shouldRetry = retryCount < MAX_RETRIES;
        let retryDelay = 0;

        if (shouldRetry) {
            if (error.name === 'ConnectionError' && error.cause) {
                switch (error.cause.errno) {
                    case 'ENOTFOUND': // DNS lookup failed
                    case 'ECONNREFUSED': // Connection refused by the server
                    case 'EHOSTUNREACH': // No route to host
                    case 'ETIMEDOUT': // Operation timed out
                    case 'ESOCKETTIMEDOUT': // Socket timed out
                        retryDelay = INITIAL_RETRY_DELAY * Math.pow(2, retryCount); // Exponential backoff
                        console.log(`Retrying in ${retryDelay / 1000} seconds...`);
                        await new Promise(resolve => setTimeout(resolve, retryDelay));
                        return saveMetadataToOpenSearch({ INDEX_NAME, metadata }, retryCount + 1); // Recursive call for retry
                }
            }
            console.error('Non-retryable error:', error);
            throw error; // Re-throw the error for other cases
        } else {
            console.error('Maximum retry attempts reached. Giving up.');
            throw error; // Re-throw the error after exhausting retries
        }
    }
}

// async function saveMetadataToOpenSearch({INDEX_NAME, metadata}) {
//     try {
//         await ensureIndexExists(INDEX_NAME)
//         const response = await client.index({
//             index: INDEX_NAME,  // Replace with your actual index name
//             body: metadata
//         });
//         if(response){
//             console.log('opensearch response:',response)
//         }
//         console.log(`Metadata saved to OpenSearch for audio: ${metadata.audio_id}`);
//     } catch (error) {
//         console.error(`Error saving metadata to OpenSearch: ${error.message}`);
//     }
// }

module.exports = { saveMetadataToOpenSearch, ensureIndexExists };
