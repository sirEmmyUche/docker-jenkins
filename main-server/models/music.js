
const MySQL = require('../database/rdbms/mysql') 
const opensearchClient = require('../database/nosql/opensearch')


class DBModel {
    /**
     * Check if music audio exist.
     * 
     * @param {string} music_id ULID of the music audio.
     * @returns
    */
    static async musicAudioExist(music_id) {
        try {
            // get audio
            const { body, statusCode } = await opensearchClient.exists({
                index: 'groovvee_audios',
                id: music_id
            });

            return statusCode == 200 && body == true;

        } catch (error) {
            throw error;
        }
    }

    /**
     * Get a Music by ID.
     * 
     * @param {string} Music_id ULID of the Music.
     * @param {array} attribute_names List of Music attribute to retrieve.
     * @returns
    */
    static async getAudioById({audio_id}) {
        try {
            const indexName = 'groovvee_audios'
            const { body } = await opensearchClient.search({
            index: indexName,
            body: {
              query: {
                match: {
                  audio_id: audio_id,
                },
              },
            },
          });
      
          if (body.hits.total.value === 0) {
            return null;
          }
      
          return body.hits.hits[0]._source;
        } catch (error) {
          console.error(error);
        }
      }
      

     /**
     * Search for audios.
     * 
     * @param {string} account_id ULID of the account.
     * @param {string} category_id music category ID.
     * @param {boolean} unpublished_audio Retrieve unpublished audios.
     * @param {string} search_query User search query.
     * @param {array} attribute_names List of audio attribute to retrieve.
     * @param {object} pagination Pagination data.
     * @returns 
     */
     static async searchAudio(
        account_id, 
        category,//  category_id,
        include_unpublished_audio, 
        search_query, 
        attribute_names, 
        pagination
    ) {
        try {
            let query_data = { match_all: {} } // Match all documents
            let sort_data = { _score: "desc" };
            const must_list = [];
            let function_list = []; // list of function to modify the scoring of the documents

            // check if the account ID is provided
            if (account_id == null) {
                // Since the search is not performed on a particular account,
                // relevant score to sort the result is important.
                function_list = [
                    {
                        exp: {
                            published_at: {
                                origin: "now",
                                offset: "7d",
                                scale: "30d",
                                decay: 0.5
                            }
                        }
                    },
                    {
                        script_score: {
                            script: {
                                source: "_score * Math.max(Math.log10((doc['like_count'].value / (1 + doc['dislike_count'].value)) * doc['view_count'].value), 1)"
                            }
                        }
                    }
                ];

            } else {
                // search a particular account
                must_list.push({
                    term: {
                        account_id: account_id
                    }
                });

                if (include_unpublished_audio) { // sort result based on created date
                    sort_data = { created_at: "desc" };

                } else { // sort result based on published date
                    sort_data = { published_at: "desc" };
                }
            }

            // search a particular category
            if (category !== null) {
                must_list.push({
                    term: {
                        category: category
                    }
                });
            }

            // check to include only published audios
            if (!include_unpublished_audio) {
                must_list.push({
                    term: {
                        visibility: "public"
                    }
                });
            }

            // check if the search query is provided
            if (search_query !== null) {
                must_list.push({
                    simple_query_string: {
                        query: search_query,
                        fields: [
                            "title",
                            "description^0.5",
                            "tags^0.3"
                        ],
                        default_operator: "OR"
                    }
                });
            }

            // check if the "must" will be used
            if (must_list.length > 0) {
                query_data = {
                    bool: {
                        must: must_list
                    }
                };
            }

            // add query to function score
            const function_score_data = {
                query: query_data
            }

            // add functions to function score
            if (function_list.length > 0) {
                function_score_data.functions = function_list;
            }

            // add score_mode to function score
            function_score_data.score_mode = "multiply";

            // build search body
            const body_data = {
                query: {
                    function_score: function_score_data
                }
            };

            // check for pagination
            if (pagination.data !== null) {
                body_data[pagination.type == 'offset' ? 'from' : 'search_after'] = pagination.data;
            }

            // add size limit to body_data
            body_data.size = pagination.limit;

            // add sort data to body_data
            body_data.sort = [sort_data];

            // search the opensearch for uploaded audios
            const response = await opensearchClient.search({
                index: 'groovvee_audios',
                body: body_data
            });

            let next_cursor = null;

            // calculate the next "search after" data
            if (pagination.limit < response.body.hits.hits.length) {
                const after_id = response.body.hits.hits[response.body.hits.hits.length - 1].sort;

                // encrypt the data
                const encrypted_after_id = utils.encrypt(JSON.stringify(after_id));

                // base64 encode the data
                next_cursor = Buffer.from(JSON.stringify(encrypted_after_id), 'utf8').toString('base64');
            }

            const search_hits = response.body.hits.hits;
            const results = [];

            // iterate through the list
            for (const hit of search_hits) {
                const audio_attributes = {}; // retrieve only the needed attribute

                // add audio ID by default
                audio_attributes.audio_id = hit['_id'];

                // iterate through the field or attribute to include in the result
                for (const attribute_name of attribute_names) {
                    audio_attributes[attribute_name] = hit['_source'][attribute_name];
                }

                // add to results
                results.push(audio_attributes);
            }

            return {
                searches: results,
                total: response.body.hits.total.value,
                next_cursor
            };

        } catch (error) {
            throw error;
        }
    }

    /**
     * Get all the audio categories.
     * 
     * @param {array} fields List of field you want to retrieve.
     * @returns 
     */
    static async getAudioCategories(fields) {
        try {
            console.log("")
            const results = await MySQL.query(
                `SELECT ${fields.join(', ')} FROM audio_categories`
            );

            return results;

        } catch (error) {
            throw error;
        }
    }

    
    /**
     * Check if audio category ID exist.
     * 
     * @param {string} category_id audio category ID.
     * @returns
     */
    static async audioCategoryExist(category_name) {
        try {
            const results = await MySQL.query(
                'SELECT 1 FROM audio_categories WHERE name = ? LIMIT 1',
                [category_name]
            );

            if (results.length < 1) {
                return false;
            }

            return true;

        } catch (error) {
            throw error;
        }
    }

    /**
     * Check if the language is supprted.
     * 
     * @param {string} language Language is ISO 639-1 codes.
     * @returns 
     */
    static async languageSupported(language) {
        try {
            const results = await MySQL.query(
                'SELECT 1 FROM languages WHERE code = ? LIMIT 1',
                [language]
            );

            if (results.length < 1) {
                return false;
            }

            return true;

        } catch (error) {
            throw error;
        }
    }

    /**
     * Create a audio.
     * 
     * @param {string} audio_id ULID of the audio.
     * @param {array} attribute_names List of attribute to be updated.
     * @param {array} attribute_values List of value that will be applied.
     * @returns
     */
    static async createAudio(audio_id, attribute_names, attribute_values) {
        try {
            // create index to insert into document
            const index_document = {};

            for (let i = 0; i < attribute_names.length; i++) {
                index_document[attribute_names[i]] = attribute_values[i];
            }

            // insert document into index
            const response = await opensearchClient.index({
                index: 'groovvee_audios',
                id: audio_id,
                body: index_document,
                refresh: true
            });

        } catch (error) {
            throw error;
        }
    }

    /**
     * Update uploaded audio attribute(s).
     * 
     * @param {string} audio_id ULID of the audio.
     * @param {array} attribute_names List of attribute to be updated.
     * @param {array} attribute_values List of value that will be applied.
     * @returns
     */
    static async updateAudioAttributes(audio_id, attribute_names, attribute_values) {
        try {
            // create update document
            const update_document = {};

            for (let i = 0; i < attribute_names.length; i++) {
                update_document[attribute_names[i]] = attribute_values[i];
            }

            // update document
            const response = await opensearchClient.update({
                index: 'groovvee_audios',
                id: audio_id,
                body: {
                    doc: update_document
                },
            });

        } catch (error) {
            throw error;
        }
    }

    /**
     * Get user's feedback about an audio.
     * 
     * @param {string} feedback_id ULID of the user's feedback.
     * @param {array} attribute_names List of attribute to retrieve.
     */
    static async getUserFeedbackById(feedback_id, attribute_names) {
        try {
            // get audio's feedback
            const { body, statusCode } = await opensearchClient.get({
                index: 'groovvee_audio_feedbacks',
                id: feedback_id
            });

            // check if the document is not found
            if (statusCode == 404) {
                return null;
            }

            // check if error occured
            if (body.error) {
                throw body.error;
            }

            // retrieve only the needed attribute
            const audio_attributes = {};

            for (let i = 0; i < attribute_names.length; i++) {
                audio_attributes[attribute_names[i]] = body['_source'][attribute_names[i]];
            }

            return audio_attributes;

        } catch (error) {
            // check if the document is not found
            if (error.meta && error.meta.statusCode == 404) {
                return null;
            }

            throw error;
        }
    }

    /**
     * Get user's feedback about a audio.
     * 
     * @param {string} audio_id ULID of the audio.
     * @param {string} account_id ULID of an account.
     */
    static async getUserFeedback(audio_id, account_id) {
        try {
            const response = await opensearchClient.search({
                index: 'groovvee_audio_feedbacks',
                body: {
                    query: {
                        bool: {
                            must: [
                                { term: { audio_id: audio_id } },
                                { term: { account_id: account_id } },
                            ],
                        },
                    },
                }
            });

            // extract and return relevant data from the response
            const feedback_results = response.body.hits.hits.map(hit => hit._source);

            // check if a feedback is found
            if (feedback_results.length < 1) {
                return null;
            }

            return feedback_results[0];

        } catch (error) {
            throw error;
        }
    }

}

module.exports = DBModel;