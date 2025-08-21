/**
 * user's account model for database operations.
 */

const utils = require('../libraries/utils');
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const MySQL = require('../database/rdbms/mysql')

class DBModel {
    
    /**
     * Check if email address already exist.
     * 
     * @param {string} email_address
     * @returns
    */
    static async emailAddressExist(email_address) {
        try {
            // generate hash of 40 characters length from user's email address
            const email_hash = crypto.createHash("sha1").update(email_address, "binary").digest("hex");

            const results = await MySQL.query(
                'SELECT 1 FROM accounts WHERE email_address_hash = ? LIMIT 1',
                [email_hash]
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
     * Check if username already exist.
     * 
     * @param {string} username
     * @returns
    */
    static async usernameExist(username) {
        try {
            const results = await MySQL.query(
                'SELECT 1 FROM accounts WHERE username = ? LIMIT 1',
                [username]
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
     * Check if any account has the phone number.
     * 
     * @param {string} phone_number User's phone number in E.164 format.
     * @returns
     */
    static async phoneNumberExist(phone_number) {
        try {
            const results = await MySQL.query(
                'SELECT 1 FROM accounts WHERE phone_number = ? LIMIT 1',
                [phone_number]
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
     * Check if country is supported.
     * 
     * @param {string} country It must be an ISO 3166-1 alpha-2 country code.
     * @returns
    */
    static async countrySupported(country) {
        try {
            const results = await MySQL.query(
                'SELECT 1 FROM countries WHERE country = ? LIMIT 1',
                [country]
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
     * @param {string} language_code Language code is ISO 639-1 codes.
     * @returns
     */
    static async languageSupported(language_code) {
        try {
            const results = await MySQL.query(
                'SELECT 1 FROM languages WHERE code = ? LIMIT 1',
                [language_code]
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
     * Return language code of the language.
     * 
     * @param {string} language Language name.
     * @returns
     */
    static async getLanguageCode(language) {
        try {
            const results = await MySQL.query(
                `SELECT code FROM languages WHERE language = ? LIMIT 1`,
                [language]
            );

            if (results.length < 1) {
                return null;
            }

            return results[0].code;

        } catch (error) {
            throw error;
        }
    }

    /**
     * Check if account exist.
     * 
     * @param {string} account_id ULID of the account.
     * @returns
    */
    static async accountExist(account_id) {
        try {
            const results = await MySQL.query(
                'SELECT 1 FROM accounts WHERE account_id = ? LIMIT 1',
                [account_id]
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
     * Create new account.
     * 
     * @param {string} account_id ULID of the account.
     * @param {object} form_data Contains the registration form data.
     * 
     * @returns
    */
    static async createAccount(account_id, form_data) {
        try {
            // generate hash of 40 characters length from user's email address
            const email_hash = crypto.createHash("sha1").update(form_data.email_address, "binary").digest("hex");

            // hash user's password before storing to database
            const hash_password =  await bcrypt.hash(form_data.password, 10);

            // create new account
            await MySQL.transaction(
                // create account
                results => {
                    return {
                        query: `INSERT INTO accounts (
                                    account_id,
                                    last_name, 
                                    first_name, 
                                    middle_name,
                                    username,
                                    phone_number,
                                    email_address, 
                                    email_address_hash, 
                                    date_of_birth,
                                    country,
                                    state,
                                    city,
                                    address,
                                    gender,
                                    role
                                ) 
                                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                        values: [
                            account_id,
                            utils.titleCaseText(form_data.last_name),
                            utils.titleCaseText(form_data.first_name),
                            form_data.middle_name ? utils.titleCaseText(form_data.middle_name) : null,
                            form_data.username,
                            form_data.phone_number ? form_data.phone_number : null,
                            form_data.email_address,
                            email_hash,
                            form_data.date_of_birth ? form_data.date_of_birth : null,
                            form_data.country,
                            form_data.state ? form_data.state : null,
                            form_data.city ? form_data.city : null,
                            form_data.address ? form_data.address : null,
                            form_data.gender ? form_data.gender : null,
                            'user' // user default role
                        ]
                    }
                },

                // create login credentials
                results => {
                    return {
                        query: `INSERT INTO login_credentials (
                                    account_id,
                                    username,
                                    email_address_hash,
                                    password
                                ) 
                                VALUES (?, ?, ?, ?)`,
                        values: [
                            account_id,
                            form_data.username,
                            email_hash,
                            hash_password
                        ]
                    }
                },

                // create account verifications
                results => {
                    return {
                        query: `INSERT INTO account_verifications (account_id) VALUES (?)`,
                        values: [account_id]
                    }
                }
            );

        } catch (error) {
            throw error;
        }
    }

    /**
     * Delete user account
     * 
     * @param {string} account_id ULID of the account.
     */
    static async deleteAccount(account_id) {
        try {
            await MySQL.transaction(
                // delete an account
                results => {
                    return {
                        query: 'DELETE FROM accounts WHERE account_id = ? LIMIT 1',
                        values: [account_id]
                    };
                },
                // delete account's credentials
                results => {
                    return {
                        query: 'DELETE FROM login_credentials WHERE account_id = ? LIMIT 1',
                        values: [account_id]
                    }
                },
                // delete user's contact verification
                results => {
                    return {
                        query: 'DELETE FROM account_verifications WHERE account_id = ? LIMIT 1',
                        values: [account_id]
                    }
                },
                // delete user's OAuth refresh token 
                results => {
                    return {
                        query: 'DELETE FROM refresh_access_tokens WHERE account_id = ?',
                        values: [account_id]
                    }
                }
            );

        } catch (error) {
            throw error;
        }
    }

    /**
     * Get list of account information.
     * 
     * @param {array} fields Field(s) to retrive from account.
     * @param {object} pagination Navigate forward or backward through pages.
     * 
     * @returns
     */
    static async getAccounts(fields, pagination) {
        try {
            let results; // variable to store query results
            let next_cursor = null; 
            let prev_cursor = null;

            // check if account_id is not provided
            if (!fields.includes('account_id')) {
                // insert account_id to the first position of the array
                fields = ['account_id'].concat(fields);
            }

            // check if cursor is null
            if (pagination.cursor == null) {
                results = await MySQL.query(
                    `SELECT ${fields.join(', ')} FROM accounts ORDER BY account_id ASC LIMIT ${pagination.limit}`
                );

            } else if (pagination.direction == 'next') { // paginate forward
                results = await MySQL.query(
                    `SELECT ${fields.join(', ')} FROM accounts WHERE account_id > ? ORDER BY account_id ASC LIMIT ${pagination.limit}`,
                    [pagination.cursor]
                );

            } else { // paginate backward
                results = await MySQL.query(
                    `SELECT ${fields.join(', ')} FROM accounts WHERE account_id < ? ORDER BY account_id ASC LIMIT ${pagination.limit}`,
                    [pagination.cursor]
                );
            }

            // determine next and previous cursors
            prev_cursor = (pagination.cursor == null || results.length == 0) ? null : results[0].account_id;
            next_cursor = results.length < pagination.limit ? null : results[results.length - 1].account_id;

            // retrieve total number of created account
            const counter_table_results = await MySQL.query(
                "SELECT row_count FROM counter_table WHERE table_name = 'accounts' LIMIT 1"
            );

            // return results and next_cursor to the controller
            return {
                accounts: results,
                next_cursor,
                prev_cursor,
                row_count: counter_table_results[0].row_count
            };

        } catch (error) {
            throw error;
        }
    }

    /**
     * Save refresh token to database.
     * 
     * @param {string} family_id ULID of the family.
     * @param {string} token_id ULID of the refresh token.
     * @param {string} account_id ULID of the account.
     * @param {string} role Access control role.
     * @param {string} scopes Scopes of the refresh token.
     * 
     * @returns
    */
    static async saveRefreshToken(family_id, token_id, account_id, role, scopes) {
        try {
            await MySQL.query(
                'INSERT INTO refresh_access_tokens (family_id, token_id, account_id, role, scopes) VALUES (?, ?, ?, ?, ?)',
                [family_id, token_id, account_id, role, scopes]
            );

        } catch (error) {
            throw error;
        }
    }

    /**
     * Get refresh token.
     * 
     * @param {string} family_id ULID of the family.
     * @returns
    */
    static async getRefreshToken(family_id) {
        try {
            const results = await MySQL.query(
                'SELECT * FROM refresh_access_tokens WHERE family_id = ? LIMIT 1',
                [family_id]
            );

            if (results.length < 1) {
                return null;
            }

            return results[0];

        } catch (error) {
            throw error;
        }
    }

    /**
     * Update refresh token id.
     * 
     * @param {string} family_id ULID of the family.
     * @param {string} token_id ULID of the refresh token.
     * 
     * @returns
    */
    static async updateRefreshTokenId(family_id, token_id) {
        try {
            await MySQL.query(
                'UPDATE refresh_access_tokens SET token_id = ? WHERE family_id = ? LIMIT 1',
                [token_id, family_id]
            );

        } catch (error) {
            throw error;
        }
    }

    /**
     * Delete refresh token.
     * 
     * @param {string} family_id ULID of the family.
     * @returns
    */
    static async deleteRefreshToken(family_id) {
        try {
            await MySQL.query(
                'DELETE FROM refresh_access_tokens WHERE family_id = ? LIMIT 1',
                [family_id]
            );

        } catch (error) {
            throw error;
        }
    }

    /**
     * Get account verification status.
     * 
     * @param {string} account_id ULID of the account.
     * @returns
    */
    static async getAccountVerificationStatus(account_id) {
        try {
            const results = await MySQL.query(
                'SELECT * FROM account_verifications WHERE account_id = ? LIMIT 1',
                [account_id]
            );

            if (results.length < 1) {
                return null;
            }

            return results[0];

        } catch (error) {
            throw error;
        }
    }

    /**
     * Update account verification status.
     * 
     * @param {string} account_id ULID of the account.
     * @param {array} fields List of field you want update.
     * @param {array} values List of value you want to update with.
     */
    static async updateAccountVerificationStatus(account_id, fields, values) {
        try {
            await MySQL.query(
                `UPDATE account_verifications SET ${fields.join(' = ?, ')} = ? WHERE account_id = ? LIMIT 1`,
                [...values, account_id]
            );

        } catch (error) {
            throw error;
        }
    }

    /**
     * Get account login credentials by email address.
     * 
     * @param {string} email_address
     * @param {array} fields
     * 
     * @returns
     */
    static async getAccountLoginCredentialsByEmail(email_address, fields) {
        try {
            // check if email address is not hashed
            // if (!/^[0-9A-Fa-f]{40}$/.test(email_address)) {
            //     // generate hash of 40 characters length from user's email address 
            //     email_address = crypto.createHash("sha1").update(req.body.username, "binary").digest("hex");
            // }

            const results = await MySQL.query(
                `SELECT ${fields.join(', ')} FROM login_credentials WHERE email_address_hash = ? LIMIT 1`,
                [email_address]
            );

            if (results.length < 1) {
                return null;
            }

            return results[0];

        } catch (error) {
            throw error;
        }
    }

    /**
     * Get account login credentials by username.
     * 
     * @param {string} username
     * @param {array} fields
     * 
     * @returns
     */
    static async getAccountLoginCredentialsByUsername(username, fields) {
        try {
            const results = await MySQL.query(
                `SELECT ${fields.join(', ')} FROM login_credentials WHERE username = ? LIMIT 1`,
                [username]
            );

            if (results.length < 1) {
                return null;
            }

            return results[0];

        } catch (error) {
            throw error;
        }
    }

    /**
     * Get account information by ID.
     * 
     * @param {string} account_id ULID of the account.
     * @param {array} fields
     * 
     * @returns
     */
    static async getAccountById(account_id, fields) {
        try {
            if(account_id == "all") return true;
            const results = await MySQL.query( 
                `SELECT ${fields.join(', ')} FROM accounts WHERE account_id = ? LIMIT 1`,
                [account_id]
            );
              
            if (results.length < 1) {
                return null;
            }
      
            return results[0];

        } catch (error) {
            throw error;
        }
    }

    /**
     * Update account information.
     * 
     * @param {string} account_id ULID of the account.
     * @param {array} fields
     * @param {array} values
     */
    static async updateAccountById(account_id, fields, values) {
        try {
            await MySQL.query(
                `UPDATE accounts SET ${fields.join(' = ?, ')} = ? WHERE account_id = ? LIMIT 1`,
                [...values, account_id]
            );

        } catch (error) {
            throw error;
        }
    }

    /**
     * Get account login password.
     * 
     * @param {string} account_id ULID of the account.
     * 
     * @returns
     */
    static async getAccountLoginPassword(account_id) {
        try {
            const results = await MySQL.query(
                'SELECT password FROM login_credentials WHERE account_id = ? LIMIT 1',
                [account_id]
            );

            if (results.length < 1) {
                return null;
            }

            return results[0].password;

        } catch (error) {
            throw error;
        }
    }

    /**
     * Update account login password.
     * 
     * @param {string} account_id ULID of the account.
     * @param {array} fields
     * @param {array} values
     */
    static async updateAccountLoginPassword(account_id, fields, values) {
        try {
            await MySQL.query(
                `UPDATE login_credentials SET ${fields.join(' = ?, ')} = ? WHERE account_id = ? LIMIT 1`,
                [...values, account_id]
            );

        } catch (error) {
            throw error;
        }
    }

    /**
     * Update account login password by email address.
     * 
     * @param {string} email_address
     */
    static async updateAccountLoginPasswordByEmail(email_address, password) {
        try {
            // check if email address is not hashed
            if (!/^[0-9A-Fa-f]{40}$/.test(email_address)) {
                // generate hash of 40 characters length from user's email address
                email_address = crypto.createHash("sha1").update(req.body.username, "binary").digest("hex");
            }

            await MySQL.query(
                'UPDATE login_credentials SET password = ? WHERE email_address_hash = ? LIMIT 1',
                [password, email_address]
            );

        } catch (error) {
            throw error;
        }
    }

    /**
     * Reset OAuth refresh access token.
     * 
     * @param {string} account_id ULID of the account.
     */
    static async resetOAuthRefreshAccessToken(account_id) {
        try {
            await MySQL.query(
                'DELETE FROM refresh_access_tokens WHERE account_id = ?',
                [account_id]
            );

        } catch (error) {
            throw error;
        }
    }

    /**
     * Get account phone number by email address.
     * 
     * @param {string} email_address
     * 
     * @returns
     */
    static async getAccountPhoneNumberByEmail(email_address) {
        try {
            // check if email address is not hashed
            if (!/^[0-9A-Fa-f]{40}$/.test(email_address)) {
                // generate hash of 40 characters length from user's email address
                email_address = crypto.createHash("sha1").update(req.body.username, "binary").digest("hex");
            }

            const results = await MySQL.query(
                'SELECT phone_number FROM accounts WHERE email_address_hash = ? LIMIT 1',
                [email_address]
            );

            if (results.length < 1) {
                return null;
            }

            return results[0].phone_number;

        } catch (error) {
            throw error;
        }
    }

    /**
     * Get user's selected prefered language.
     * 
     * @param {string} email_address
     * 
     * @returns
     */
    static async getUserPreferedlanguageByEmail(email_address) {
        try {
            // check if email address is not hashed
            if (!/^[0-9A-Fa-f]{40}$/.test(email_address)) {
                // generate hash of 40 characters length from user's email address
                email_address = crypto.createHash("sha1").update(req.body.username, "binary").digest("hex");
            }

            const results = await MySQL.query(
                `SELECT 
                    A.language,
                    B.code 
                FROM accounts AS A LEFT JOIN languages AS B ON A.language = B.language 
                WHERE A.email_address_hash = ? LIMIT 1`,
                [email_address]
            );

            if (results.length < 1) {
                return null;
            }

            return results[0];

        } catch (error) {
            throw error;
        }
    }

    /**
 * Add a new interest for a user.
 * 
 * @param {number} accountId - The account's ID.
 * @param {number} interestId - The ID of the interest to associate with the account.
 * @returns {boolean} - Returns true if the operation is successful.
 */
static async addUserInterest(accountId, interestId) {
    try {
        // Insert the new interest for the account into the user_interests table
        const result = await MySQL.query(
            'INSERT INTO user_interests (account_id, interest_id) VALUES (?, ?)',
            [accountId, interestId]
        );

        return result.affectedRows > 0;
    } catch (error) {
        throw error;
    }
}

/**
 * Retrieve all interests for an account.
 * 
 * @param {number} accountId - The account's ID.
 * @returns {Array<Object>} - An array of interests linked to the account.
 */
static async getUserInterests(accountId) {
    try {
        const results = await MySQL.query(accountId != "all" ?
            `SELECT i.id AS interest_id, i.name AS interest_name 
             FROM user_interests ui
             INNER JOIN interests i ON ui.interest_id = i.id
             WHERE ui.account_id = ?`: `SELECT * FROM interests`,
            [accountId]
        );
        // Format results as an array of interest objects
        return results.map(row => (accountId != "all" ? {
            interest_id: row.interest_id,
            interest_name: row.interest_name,
        }:{
            id:row.id,
            name:row.name,
            category:row.category
        }));
    } catch (error) {
        throw error;
    }
}

}

// export the module
module.exports = DBModel;