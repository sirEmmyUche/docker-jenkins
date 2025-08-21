/**
 * user's account model for database operations.
 */

const ULID = require('ulid');
const utils = require('../libraries/utils');
const opensearchClient = require('../database/nosql/opensearch')
const MySQL = require('../database/rdbms/mysql')

class DBModel {

    /**
     * delete video by video_id.
     * 
     * @param {string} video_id ULID of the video.
     * @param {string} accountId ULID of the video.
     * @returns
    */

    static async deleteVideoById({ indexName, id, account_id }) {
        try {
          const video = await opensearchClient.deleteByQuery({
            index: indexName,
            body: {
              query: {
                bool: {
                  must: [
                    {
                      term: {
                        video_id: id, // exact match
                      },
                    },
                    {
                      term: {
                        account_id: account_id, // exact match
                      },
                    },
                  ],
                },
              },
            },
            refresh: true // optional but ensures immediate visibility of deletion
          });
      
          return video;
        } catch (error) {
          console.error("Delete video error:", error?.meta?.body || error);
        //   throw error;
        }
      }
      


    /**
     * Get a video by ID.
     * 
     * @param {string} id ULID of the video.
     * @param {array} attribute_names List of video attribute to retrieve.
     * @returns
    */
    static async getVideoById({indexName, id}) {
        try {
          const { body } = await opensearchClient.search({
            index: indexName,
            body: {
              query: {
                match: {
                  video_id: id,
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
     * Search for videos.
     */
    
    static async searchVideos({ account_id, categories, search_query, page = 1, size = 10 }) {
        try {
          const INDEX_NAMES = ['groovvee_videos', 'groovvee_short_videos'];
      
          const queries = INDEX_NAMES.map((indexName) => {
            const mustQueries = [];
      
            if (search_query) {
              mustQueries.push({
                multi_match: {
                  fields: ['title'],
                  query: search_query,
                  fuzziness: 'AUTO',
                },
              });
            }
      
            if (categories) {
              mustQueries.push({
                match: {
                  categories: {
                    query: categories,
                    fuzziness: 'AUTO',
                  },
                },
              });
            }
      
            const filters = [];
      
            if (account_id) {
              filters.push({
                term: { account_id },
              });
            }
      
            return {
              index: indexName,
              body: {
                query: {
                  bool: {
                    must: mustQueries,
                    filter: filters,
                  },
                },
                from: 0,
                size: page * size,
              },
            };
          });
      
          const responses = await Promise.all(
            queries.map((query) => opensearchClient.search(query))
          );
      
          const allHits = responses
            .flatMap((response) => (response?.hits?.hits || []))
            .sort((a, b) => b._score - a._score);
      
          const total = allHits.length;
      
          const start = (page - 1) * size;
          const end = start + size;
      
          const paginatedHits = allHits.slice(start, end);
      
          const results = paginatedHits.map((hit) => ({
            ...hit._source,
            _score: hit._score,
          }));
          
          console.log({results})
          return {
            results,
            pagination: {
              page,
              size,
              total,
            },
          };
        } catch (error) {
          console.error('Search error:', error);
          throw error;
        }
      }
      
    

    // static async searchVideos ({account_id, categories, search_query, page, size,
    //   }){
    //     try{
    //         const INDEX_NAMES = ['groovvee_videos', 'groovvee_short_videos'];
        
    //         const queries = INDEX_NAMES.map((indexName) => ({
    //           index: indexName,
    //           body: {
    //             query: {
    //               bool: {
    //                 must: [
    //                   {
    //                     match: {
    //                       title: search_query,
    //                     },
    //                   },
    //                 ],
    //                 filter: [],
    //               },
    //             },
    //             from: (page - 1) * size,
    //             size,
    //           },
    //         }));
          
    //         if (account_id) {
    //           queries.forEach((query) => {
    //             query.body.query.bool.filter.push({
    //               term: {
    //                 account_id,
    //               },
    //             });
    //           });
    //         }
          
    //         if (categories) {
    //           queries.forEach((query) => {
    //             query.body.query.bool.filter.push({
    //               term: {
    //                 categories,
    //               },
    //             });
    //           });
    //         }

    //         const responses = await Promise.all(queries.map((query) => opensearchClient.search(query)));

    //         responses.forEach((response, index) => {
    //             if (!response || !response.hits) {
    //             console.error(`Error in response ${index}:`, response);
    //             }
    //         });

    //         const results = responses.filter((response) => response && response.hits).flatMap((response) => response.hits.hits);
    //         const total = responses.filter((response) => response && response.hits).reduce((acc, response) => acc + response.hits.total.value, 0);

    //         return {
    //             results,
    //             pagination: {
    //             page,
    //             size,
    //             total,
    //             },
    //         };
          
    //     }catch(error){
    //         throw error
    //     }
    //   };
      
      

    // get all videos
    
    static async getAllVideos({page = 1, size = 10, indexName}) {
        try {
        // console.log({page, size, indexName})
          const from = (page - 1) * size;
          const result = await opensearchClient.search({
            index: indexName,
            from,
            size,
            body: {
              query: {
                match_all: {}
              }
            }
          });
      
        //   console.log('model opensearch result:', result);

          if (result.body.hits.hits.length == 0 ) return null
      
          return {
            videos: result.body.hits.hits.map(hit => hit._source),
            pagination: {
              currentPage: page,
              pageSize: size,
              totalPages: Math.ceil(result.body.hits.total.value / size),
              totalItems: result.body.hits.total.value
            }
          };
        } catch (error) {
          console.error(error);
        }
      }
   
    /**
     * Get all the video categories.
     * 
     * @param {array} fields List of field you want to retrieve.
     * @returns 
     */
    static async getVideoCategories(fields) {
        try {
            const results = await MySQL.query(
                `SELECT ${fields.join(', ')} FROM video_categories`
            );

            return results;

        } catch (error) {
            throw error;
        }
    }

    /**
     * Check if Video category ID exist.
     * 
     * @param {string} category Video category.
     * @returns
     */
    static async videoCategoryExist(category) {
        try {
            const results = await MySQL.query(
                'SELECT 1 FROM video_categories WHERE name = ? LIMIT 1',
                [category]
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
     * Create a video.
     * 
     * @param {string} video_id ULID of the video.
     * @param {array} attribute_names List of attribute to be updated.
     * @param {array} attribute_values List of value that will be applied.
     * @returns
     */
    static async createVideo() {
        try {
           

        } catch (error) {
            throw error;
        }
    }

    /**
     * Update uploaded video attribute(s).
     * 
     * @param {string} video_id ULID of the video.
     * @param {array} attribute_names List of attribute to be updated.
     * @param {array} attribute_values List of value that will be applied.
     * @returns
     */
    static async updateVideoAttributes(video_id, attribute_names, attribute_values) {
        try {
            // create update document
            const update_document = {};

            for (let i = 0; i < attribute_names.length; i++) {
                update_document[attribute_names[i]] = attribute_values[i];
            }

            // update document
            const response = await opensearchClient.update({
                index: 'groovvee_videos',
                id: video_id,
                body: {
                    doc: update_document
                },
            });

        } catch (error) {
            throw error;
        }
    }

    /**
     * Delete document by query.
     * 
     * @param {string} index Index to perform operation on.
     * @param {string} attribute_name Attribute name.
     * @param {string} attribute_value Attribute value.
     * @returns 
     */
    // static async deleteDocumentBy(index, attribute_name, attribute_value) {
    //     try {
    //         // prepare the match
    //         const match = {};
    //         match[attribute_name] = attribute_value;

    //         // delete the document from index
    //         const response = await opensearchClient.deleteByQuery({
    //             index: index,
    //             body: {
    //                 query: {
    //                     match: match
    //                 }
    //             }
    //         });

    //     } catch (error) {
    //         throw error;
    //     }
    // }

    /**
     * Insert comment about a video into database.
     * 
     * @param {string} video_id ULID of the video.
     * @param {string} comment_id ULID of the comment.
     * @param {string} account_id ULID of an account.
     * @param {string} comment Comment that will be inserted.
     * @returns 
     */
    static async insertVideoComment(video_id, comment_id, account_id, comment) {
        try {
            await MySQL.transaction(
                // insert comment into database
                results => {
                    return {
                        query: `INSERT INTO video_comments (
                                    comment_id,
                                    parent_id,
                                    account_id,
                                    comment
                                ) 
                                VALUES (?, ?, ?, ?)`, 
                        values: [
                            comment_id,
                            video_id,
                            account_id,
                            comment
                        ]
                    }
                },

                // aggregate comment count
                results => {
                    return {
                        query: `INSERT INTO video_comment_counter (parent_id) VALUES (?) 
                                ON DUPLICATE KEY UPDATE comment_count = comment_count + 1`, 
                        values: [video_id]
                    }
                }
            );

        } catch (error) {
            throw error;
        }
    }

    /**
     * Insert comment about a video into database.
     * 
     * @param {string} parent_id ULID of the parent comment.
     * @param {string} comment_id ULID of the comment.
     * @param {string} account_id ULID of an account.
     * @param {string} comment Comment that will be inserted.
     * @returns 
     */
    static async insertVideoSubcomment(parent_id, comment_id, account_id, comment) {
        try {
            await MySQL.transaction(
                // insert comment into database
                results => {
                    return {
                        query: `INSERT INTO video_comments (
                                    comment_id,
                                    parent_id,
                                    account_id,
                                    comment
                                ) 
                                VALUES (?, ?, ?, ?)`, 
                        values: [
                            comment_id,
                            parent_id,
                            account_id,
                            comment
                        ]
                    }
                },

                // update reply count
                results => {
                    return {
                        query: `UPDATE video_comments 
                                SET reply_count = reply_count + 1 
                                WHERE comment_id = ? LIMIT 1`,
                        values: [
                            parent_id
                        ]
                    }
                }
            );

        } catch (error) {
            throw error;
        }
    }

    /**
     * Get list of comment for a video.
     * 
     * @param {string} video_id ULID of the video.
     * @param {array} fields Field(s) to retrive from comment.
     * @param {object} pagination Navigate forward or backward through pages.
     * @param {string} level Comment level.
     * @param {number} subcomment_count Total reply under a comment.
     * @param {boolean} add_user_feedback Specify to add feedback or not.
     * @param {string} account_id User's account ID.
     * 
     * @returns
     */
    static async getListOfComment(
        video_id, 
        fields, 
        pagination, 
        level, 
        subcomment_count, 
        add_user_feedback, 
        account_id
    ) {
        try {
            let results; // variable to store query results
            let transformed_fields;
            let next_cursor = null;
            let prev_cursor = null;

            // check if comment_id is not provided
            if (!fields.includes('comment_id')) {
                // insert comment_id to the first position of the array
                fields = ['comment_id'].concat(fields);
            }

            // check if "account" field is provided
            if (fields.includes('account')) {
                transformed_fields = fields.map(field => {
                    if (field == 'account') {
                        return `B.account_id, B.username, CONCAT('${gConfig.AWS_DISTRIBUTION_DOMAIN_NAME}/', B.profile_picture) AS profile_picture`;
                    }

                    return `A.${field}`;
                });
            }

            // check if cursor is null
            if (pagination.cursor == null) {
                // check if "account" field should be retrieved
                if (fields.includes('account')) {
                    results = await MySQL.query(
                        `SELECT ${transformed_fields.join(', ')} 
                        FROM video_comments AS A LEFT JOIN accounts AS B 
                        ON A.account_id = B.account_id 
                        WHERE A.parent_id = ? ORDER BY A.comment_id ASC LIMIT ${pagination.limit}`,
                        [video_id]
                    );

                } else {
                    results = await MySQL.query(
                        `SELECT ${fields.join(', ')} FROM video_comments WHERE parent_id = ? ORDER BY comment_id ASC LIMIT ${pagination.limit}`,
                        [video_id]
                    );
                }

            } else if (pagination.direction == 'next') { // paginate forward
                // check if "account" field should be retrieved
                if (fields.includes('account')) {
                    results = await MySQL.query(
                        `SELECT ${transformed_fields.join(', ')} 
                        FROM video_comments AS A LEFT JOIN accounts AS B 
                        ON A.account_id = B.account_id 
                        WHERE A.parent_id = ? AND A.comment_id > ? ORDER BY A.comment_id ASC LIMIT ${pagination.limit}`,
                        [video_id, pagination.cursor]
                    );

                } else {
                    results = await MySQL.query(
                        `SELECT ${fields.join(', ')} FROM video_comments WHERE parent_id = ? AND comment_id > ? ORDER BY comment_id ASC LIMIT ${pagination.limit}`,
                        [video_id, pagination.cursor]
                    );
                }

            } else { // paginate backward
                // check if "account" field should be retrieved
                if (fields.includes('account')) {
                    results = await MySQL.query(
                        `SELECT ${transformed_fields.join(', ')} 
                        FROM video_comments AS A LEFT JOIN accounts AS B 
                        ON A.account_id = B.account_id 
                        WHERE A.parent_id = ? AND A.comment_id < ? ORDER BY A.comment_id ASC LIMIT ${pagination.limit}`,
                        [video_id, pagination.cursor]
                    );

                } else {
                    results = await MySQL.query(
                        `SELECT ${fields.join(', ')} FROM video_comments WHERE parent_id = ? AND comment_id < ? ORDER BY comment_id ASC LIMIT ${pagination.limit}`,
                        [video_id, pagination.cursor]
                    );
                }
            }

            let user_feedbacks = [];

            // check to retrieve user's current feedback on each of the comment
            if (add_user_feedback && results.length > 0) {
                user_feedbacks = await MySQL.query(
                    `SELECT id, like_dislike FROM video_comment_feedbacks 
                     WHERE id IN (${results.map(() => '?').join(', ')})`,
                    results.map(data => {
                        return utils.combineULIDs(ULID, account_id, data.comment_id);
                    })
                );
            }

            // retrieve total number of comment under a parent
            if (level == '1') {
                const count_results = await MySQL.query(
                    "SELECT comment_count FROM video_comment_counter WHERE parent_id = ? LIMIT 1",
                    [video_id]
                );

                subcomment_count = count_results[0].comment_count;
            }

            // determine next and previous cursors
            prev_cursor = (pagination.cursor == null || results.length == 0) ? null : results[0].comment_id;
            next_cursor = results.length < pagination.limit ? null : results[results.length - 1].comment_id;

            const transformed_results = [];

            // iterate through the result
            for (const comment of results) {
                // construct JSON Object of a particulaer format
                const transformed_result = {};

                // iterate through the fields
                for (let i = 0; i < fields.length; i++) {
                    if (fields[i] == 'account') {
                        transformed_result[fields[i]] = {
                            id: comment.account_id,
                            name: comment.username,
                            profile_picture: comment.profile_picture
                        };

                    } else {
                        transformed_result[fields[i]] = comment[fields[i]];
                    }
                }

                // add user's feedback
                if (add_user_feedback) {
                    const feedback = user_feedbacks.find(data => {
                        if (data.id == utils.combineULIDs(ULID, account_id, comment.comment_id)) {
                            return true;
                        }

                        return false;
                    });

                    if (feedback) { // feedback exist
                        transformed_result['user_feedback'] = {
                            is_liked: feedback.like_dislike == 1 ? true : false,
                            is_disliked: feedback.like_dislike == 0 ? true : false
                        };

                    } else { // no feedback
                        transformed_result['user_feedback'] = {
                            is_liked: false,
                            is_disliked: false
                        };
                    }
                }

                transformed_results.push(transformed_result);
            }

            // return results and next_cursor to the controller
            return {
                comments: transformed_results,
                next_cursor,
                prev_cursor,
                comment_total_count: subcomment_count
            };

        } catch (error) {
            throw error;
        }
    }

    /**
     * Get a comment for a video by ID.
     * 
     * @param {string} comment_id ULID of the comment to retrieve.
     * @param {array} fields Field(s) to retrive from comment.
     * @param {boolean} add_user_feedback Specify to add feedback or not.
     * @param {string} account_id User's account ID.
     * 
     * @returns
     */
    static async getCommentById(comment_id, fields, add_user_feedback = false, account_id) {
        try {
            let results; // variable to store query results
            let comment_id_added = false;
            let transformed_fields;

            // check if comment_id is not provided
            if (!fields.includes('comment_id')) {
                fields.push('comment_id'); // add comment_id
                comment_id_added = true;
            }

            // check if "account" field is provided
            if (fields.includes('account')) {
                transformed_fields = fields.map(field => {
                    if (field == 'account') {
                        return `B.account_id, B.username, CONCAT('${gConfig.AWS_DISTRIBUTION_DOMAIN_NAME}/', B.profile_picture) AS profile_picture`;
                    }

                    return `A.${field}`;
                });

                // retrieve a comment
                results = await MySQL.query(
                    `SELECT ${transformed_fields.join(', ')} 
                    FROM video_comments AS A LEFT JOIN accounts AS B 
                    ON A.account_id = B.account_id 
                    WHERE A.comment_id = ? LIMIT 1`,
                    [comment_id]
                );

            } else {
                results = await MySQL.query(
                    `SELECT ${fields.join(', ')} FROM video_comments WHERE comment_id = ? LIMIT 1`,
                    [comment_id]
                );
            }

            // check if comment is found
            if (results.length < 1) {
                return null;
            }

            let user_feedback = [];

            // check to retrieve user's current feedback
            if (add_user_feedback) {
                user_feedback = await MySQL.query(
                    'SELECT like_dislike FROM video_comment_feedbacks WHERE id = ? LIMIT 1',
                    utils.combineULIDs(ULID, account_id, results[0].comment_id)
                );
            }

            const transformed_result = {};

            // construct JSON Object of a particulaer format
            for (let i = 0; i < fields.length; i++) {
                if (fields[i] == 'account') {
                    transformed_result[fields[i]] = {
                        id: results[0].account_id,
                        name: results[0].username,
                        profile_picture: results[0].profile_picture
                    };

                } else {
                    if (!(fields[i] == 'comment_id' && comment_id_added)) {
                        transformed_result[fields[i]] = results[0][fields[i]];
                    }
                }
            }

            // check if user's feedback should be added
            if (add_user_feedback) {
                // check if the feedback exist
                if (user_feedback.length > 0) {
                    transformed_result['user_feedback'] = {
                        is_liked: user_feedback.like_dislike == 1 ? true : false,
                        is_disliked: user_feedback.like_dislike == 0 ? true : false
                    };

                } else { // no feedback
                    transformed_result['user_feedback'] = {
                        is_liked: false,
                        is_disliked: false
                    };
                }
            }

            return transformed_result;

        } catch (error) {
            throw error;
        }
    }

    /**
    * Delete a comment for a video.
    * 
    * @param {string} comment_id ULID of the comment to retrieve.
    * @param {array} fields Field(s) to retrive from comment.
    * 
    */
    static async deleteVideoComment(comment_id, parent_id) {
        try {
            await MySQL.transaction(
                // delete comment and it subcomment(s)
                results => {
                    return {
                        query: `DELETE FROM video_comments WHERE comment_id = ? OR parent_id = ?`,
                        values: [
                            comment_id, 
                            comment_id
                        ]
                    }
                },

                // update comment counter
                results => {
                    return {
                        query: `UPDATE video_comment_counter 
                                SET comment_count = comment_count - 1 
                                WHERE parent_id = ? LIMIT 1`,
                        values: [
                            parent_id
                        ]
                    }
                }
            );

        } catch (error) {
            throw error;
        }
    }

    /**
     * Delete a reply for a comment.
     * 
     * @param {string} parent_id ULID of the comment parent.
     * @param {string} reply_id ULID of the reply.
     * 
     */
    static async deleteVideoSubcomment(parent_id, reply_id) {
        try {
            await MySQL.transaction(
                // delete reply into database
                results => {
                    return {
                        query: `DELETE FROM video_comments WHERE comment_id = ? LIMIT 1`,
                        values: [
                            reply_id
                        ]
                    }
                },

                // update reply count
                results => {
                    return {
                        query: `UPDATE video_comments 
                                SET reply_count = reply_count - 1 
                                WHERE comment_id = ? LIMIT 1`,
                        values: [
                            parent_id
                        ]
                    }
                }
            );

        } catch (error) {
            throw error;
        }
    }

    /**
     * Get user's feedback about a video.
     * 
     * @param {string} video_id ULID of the video.
     * @param {string} account_id ULID of an account.
     */
    static async getUserFeedback(video_id, account_id) {
        try {
            const response = await opensearchClient.search({
                index: 'groovvee_video_feedbacks',
                body: {
                    query: {
                        bool: {
                            must: [
                                { term: { video_id: video_id } },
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

    /**
     * Get user's feedback about a video.
     * 
     * @param {string} feedback_id ULID of the user's feedback.
     * @param {array} attribute_names List of attribute to retrieve.
     */
    static async getUserFeedbackById(feedback_id, attribute_names) {
        try {
            // get video's feedback
            const { body, statusCode } = await opensearchClient.get({
                index: 'groovvee_video_feedbacks',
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
            const video_attributes = {};

            for (let i = 0; i < attribute_names.length; i++) {
                video_attributes[attribute_names[i]] = body['_source'][attribute_names[i]];
            }

            return video_attributes;

        } catch (error) {
            // check if the document is not found
            if (error.meta && error.meta.statusCode == 404) {
                return null;
            }

            throw error;
        }
    }

    /**
     * Insert video's comment feedback.
     * 
     * @param {string} feedback_id ULID of the user's feedback.
     * @param {string} account_id ULID of an account.
     * @param {number} value Value to insert.
     */
    static async insertCommentFeedback(feedback_id, account_id, value) {
        try {
            await MySQL.query(
                `INSERT INTO video_comment_feedbacks (
                    id,
                    account_id,
                    like_dislike
                ) 
                VALUES (?, ?, ?)`,
                [
                    feedback_id,
                    account_id,
                    value
                ]
            );

        } catch (error) {
            throw error;
        }
    }

    /**
     * Update video's feedback state.
     * 
     * @param {string} feedback_id ULID of the user's feedback.
     * @param {number} value Value to insert.
     */
    static async updateCommentFeedback(feedback_id, value) {
        try {
            await MySQL.query(
                `UPDATE video_comment_feedbacks SET like_dislike = ? 
                 WHERE id = ? LIMIT 1`,
                [value, feedback_id]
            );

        } catch (error) {
            throw error;
        }
    }

    /**
     * Remove video's feedback state
     * 
     * @param {string} feedback_id ULID of the user's feedback.
     */
    static async removeCommentFeedback(feedback_id) {
        try {
            await MySQL.query(
                `DELETE FROM video_comment_feedbacks WHERE id = ? LIMIT 1`,
                [feedback_id]
            );

        } catch (error) {
            throw error;
        }
    }

    /**
     * Get user's feedback about a comment.
     * 
     * @param {string} feedback_id ULID of the user's feedback.
     * @param {array} fields List of field to retrieve.
     */
    static async getUserFeedbackOfCommentById(feedback_id, fields) {
        try {
            const results = await MySQL.query(
                `SELECT ${fields.join(', ')} FROM video_comment_feedbacks WHERE id = ? LIMIT 1`,
                [feedback_id]
            );

            if (results.length < 1) {
                return null;
            }

            return results;

        } catch (error) {
            throw error;
        }
    }

    /**
     * Increment like count and decrement dislike count of a comment.
     * 
     * @param {string} comment_id ULID of the comment.
     */
    static async incrementLikeAndDecrementDislikeCountOfComment(comment_id) {
        try {
            await MySQL.query(
                `UPDATE video_comments 
                 SET like_count = like_count + 1, 
                 dislike_count = dislike_count - 1 
                 WHERE comment_id = ? LIMIT 1`,
                [comment_id]
            );

        } catch (error) {
            throw error;
        }
    }

    /**
     * Increment dislike count and decrement like count of a comment.
     * 
     * @param {string} comment_id ULID of the comment.
     */
    static async incrementDislikeAndDecrementLikeCountOfComment(comment_id) {
        try {
            await MySQL.query(
                `UPDATE video_comments 
                 SET dislike_count = dislike_count + 1, 
                 like_count = like_count - 1 
                 WHERE comment_id = ? LIMIT 1`,
                [comment_id]
            );

        } catch (error) {
            throw error;
        }
    }

    /**
     * Increment like count of a comment.
     * 
     * @param {string} comment_id ULID of the comment.
     */
    static async incrementLikeCountOfComment(comment_id) {
        try {
            await MySQL.query(
                `UPDATE video_comments SET like_count = like_count + 1 WHERE comment_id = ? LIMIT 1`,
                [comment_id]
            );

        } catch (error) {
            throw error;
        }
    }

    /**
     * Decrement like count of a comment.
     * 
     * @param {string} comment_id ULID of the comment.
     */
    static async decrementLikeCountOfComment(comment_id) {
        try {
            await MySQL.query(
                `UPDATE video_comments SET like_count = like_count - 1 WHERE comment_id = ? LIMIT 1`,
                [comment_id]
            );

        } catch (error) {
            throw error;
        }
    }

    /**
     * Increment dislike count of a comment.
     * 
     * @param {string} comment_id ULID of the comment.
     */
    static async incrementDislikeCountOfComment(comment_id) {
        try {
            await MySQL.query(
                `UPDATE video_comments SET dislike_count = dislike_count + 1 WHERE comment_id = ? LIMIT 1`,
                [comment_id]
            );

        } catch (error) {
            throw error;
        }
    }

    /**
     * Dcrement dislike count of a comment.
     * 
     * @param {string} comment_id ULID of the comment.
     */
    static async decrementDislikeCountOfComment(comment_id) {
        try {
            await MySQL.query(
                `UPDATE video_comments SET dislike_count = dislike_count - 1 WHERE comment_id = ? LIMIT 1`,
                [comment_id]
            );

        } catch (error) {
            throw error;
        }
    }

    /**
     * Increment like count of a video.
     * 
     * @param {string} video_id ULID of the video.
     * @returns {Promise<void>}
     */
    static async incrementLikeCount(video_id) {
        try {
            await opensearchClient.update({
                index: 'groovvee_videos',
                id: video_id,
                body: {
                    script: {
                        source: `
                            if (ctx._source.containsKey('like_count')) {
                                ctx._source.like_count += 1;
                            } else {
                                ctx._source.like_count = 1;
                            }
                        `
                    }
                }
            });
        } catch (error) {
            throw error;
        }
    }

    /**
     * Decrement like count of a video.
     * 
     * @param {string} video_id ULID of the video.
     * @returns {Promise<void>}
     */
    static async decrementLikeCount(video_id) {
        try {
            await opensearchClient.update({
                index: 'groovvee_videos',
                id: video_id,
                body: {
                    script: {
                        source: `
                            if (ctx._source.containsKey('like_count')) {
                                ctx._source.like_count = Math.max(0, ctx._source.like_count - 1);
                            } else {
                                ctx._source.like_count = 0;
                            }
                        `
                    }
                }
            });
        } catch (error) {
            throw error;
        }
    }

    /**
     * Increment dislike count of a video.
     * 
     * @param {string} video_id ULID of the video.
     * @returns {Promise<void>}
     */
    static async incrementDislikeCount(video_id) {
        try {
            await opensearchClient.update({
                index: 'groovvee_videos',
                id: video_id,
                body: {
                    script: {
                        source: `
                            if (ctx._source.containsKey('dislike_count')) {
                                ctx._source.dislike_count += 1;
                            } else {
                                ctx._source.dislike_count = 1;
                            }
                        `
                    }
                }
            });
        } catch (error) {
            throw error;
        }
    }

    /**
     * Decrement dislike count of a video.
     * 
     * @param {string} video_id ULID of the video.
     * @returns {Promise<void>}
     */
    static async decrementDislikeCount(video_id) {
        try {
            await opensearchClient.update({
                index: 'groovvee_videos',
                id: video_id,
                body: {
                    script: {
                        source: `
                            if (ctx._source.containsKey('dislike_count')) {
                                ctx._source.dislike_count = Math.max(0, ctx._source.dislike_count - 1);
                            } else {
                                ctx._source.dislike_count = 0;
                            }
                        `
                    }
                }
            });
        } catch (error) {
            throw error;
        }
    }

}

// export the module
module.exports = DBModel;