const { Client } = require('@opensearch-project/opensearch');

// OpenSearch client setup (replace with your actual credentials and server details)
const opensearchClient = new Client({
  node: 'http://opensearch:9200',
});

// Define the mapping properties
// const mappingProperties = {
//   video_id: { type: 'keyword' },
//   account_id: { type: 'keyword' },
//   like_count: { type: 'integer' },
//   description:{type: 'text'},
//   dislike_count: { type: 'integer' },
//   title: { type: 'text' },
//   original_name: { type: 'text' },
//   transcoded: { type: 'boolean' },
//   thumbnail_path: { type: 'keyword' },
//   transcoded_video_path: { type: 'keyword' },
//   categories: { type: 'text' },
//   created_at: {type: 'date'}
// };

const mappingProperties = {
  account_id: { type: 'keyword' },
  video_id: { type: 'keyword' },
  title: { type: 'text', analyzer: 'standard' },
  original_name: { type: 'text' },
  description: { type: 'text', analyzer: 'standard' },
  thumbnail_path: { type: 'keyword' },
  transcoded_video_path:{ type: 'keyword' },
  category: { type: 'keyword' },
  tags: { type: 'keyword' },
  language: { type: 'keyword' },
  stream: { type: 'keyword' },
  view_count: { type: 'integer' },
  like_count: { type: 'integer' },
  dislike_count: { type: 'integer' },
  comment_count: { type: 'integer' },
  visibility: { type: 'keyword' },
  transcoded: { type: 'boolean' },
  created_at: { type: 'date' },
  published_at: { type: 'date' },
  updated_at: { type: 'date' }
};


const audioMappingProperties = {
  account_id: { type: 'keyword' },
  audio_id: { type: 'keyword' },
  title: { type: 'text', analyzer: 'standard' },
  original_name: { type: 'text' },
  description: { type: 'text', analyzer: 'standard' },
  thumbnail_path: { type: 'keyword' },
  transcoded_audio_path:{ type: 'keyword' },
  category: { type: 'keyword' },
  tags: { type: 'keyword' },
  language: { type: 'keyword' },
  stream: { type: 'keyword' },
  view_count: { type: 'integer' },
  like_count: { type: 'integer' },
  dislike_count: { type: 'integer' },
  comment_count: { type: 'integer' },
  visibility: { type: 'keyword' }, //public, private, unlisted
  transcoded: { type: 'boolean' },
  created_at: { type: 'date' },
  published_at: { type: 'date' },
  updated_at: { type: 'date' }
};

// Function to create an index with a given name and mapping
async function createIndex(indexName) {
  try {
    const indexExistsResponse = await opensearchClient.indices.exists({ index: indexName });
    if (!indexExistsResponse.body) {
      const createIndexResponse = await opensearchClient.indices.create({
        index: indexName,
        body: {
          mappings: {
            properties: indexName =='groovvee_audios'? audioMappingProperties : mappingProperties
          }
        }
      });
      console.log(`Index created: ${indexName}`);
    } else {
      console.log(`Index ${indexName} already exists`);
    }
  } catch (error) {
    console.error(`Error creating or checking index ${indexName}:`, error);
  }
}

// Create two indexes with similar mapping properties
async function createIndexes() {
  await createIndex('groovvee_videos');
  await createIndex('groovvee_short_videos');
  await createIndex('groovvee_audios');
}

// Call the function to create the indexes
createIndexes();

module.exports = opensearchClient;


