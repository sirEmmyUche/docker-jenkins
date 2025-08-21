/**
 * Acount Controller Module.
 */

const { CustomError } = require('../libraries/custom_errors');
const utils = require('../libraries/utils');
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const fs = require('fs');
const validator = require('validator');
const { isValidPhoneNumber } = require('libphonenumber-js');
const { State, City } = require('country-state-city');
const ULID = require('ulid');
const { v4: uuidv4 } = require('uuid');
const account_model = require('../models/account');
const twilio = require('twilio');
const ejs = require('ejs');
const postmark = require('postmark');
const {
    S3Client,
    DeleteObjectCommand,
    PutObjectCommand
} = require('@aws-sdk/client-s3');
const { createPresignedPost } = require('@aws-sdk/s3-presigned-post');
const path = require('path');
const interest_model = require('../models/interest')

// create S3 service client
// const s3Client = new S3Client({
//     region: gConfig.AWS_BUCKET_REGION, // region where the bucket reside
//     credentials: {
//         accessKeyId: gConfig.AWS_ACCESS_KEY_ID,
//         secretAccessKey: gConfig.AWS_SECRET_ACCESS_KEY
//     }
// });

class Controller {

    /**
     * Create an account.
     * 
     */
    static async createAccount(req, res, next) {
        try {
            const invalid_inputs = []; // array to hold invalid inputs

            if (!req.body.last_name) { // required
                invalid_inputs.push({
                    name: 'last_name',
                    message: 'Input required'
                });

            } else if (!/^[a-z ,.'-]+$/i.test(req.body.last_name)) {
                invalid_inputs.push({
                    name: 'last_name',
                    message: 'Invalid input'
                });
            }

            if (!req.body.first_name) { // required
                invalid_inputs.push({
                    name: 'first_name',
                    message: 'Input required'
                });

            } else if (!/^[a-z ,.'-]+$/i.test(req.body.first_name)) {
                invalid_inputs.push({
                    name: 'first_name',
                    message: 'Invalid input'
                });
            }

            if (!req.body.username) { // required
                invalid_inputs.push({
                    name: 'username',
                    message: 'Input required'
                });

            } else if (!/^[a-z0-9_-]+$/i.test(req.body.username)) {
                invalid_inputs.push({
                    name: 'username',
                    message: 'Invalid input'
                });

            } else if (await account_model.usernameExist(req.body.username)) {
                invalid_inputs.push({
                    name: 'username',
                    message: 'Username already exists'
                });
            }

            if (req.body.middle_name && !/^[a-z ,.'-]+$/i.test(req.body.middle_name)) { // optional
                invalid_inputs.push({
                    name: 'middle_name',
                    message: 'Invalid input'
                });
            }

            if (!req.body.email_address) { // required
                invalid_inputs.push({
                    name: 'email_address',
                    message: 'Input required'
                });

            } else if (!validator.isEmail(req.body.email_address)) {
                invalid_inputs.push({
                    name: 'email_address',
                    message: 'Email address not acceptable'
                });

            } else if (await account_model.emailAddressExist(req.body.email_address)) {
                invalid_inputs.push({
                    name: 'email_address',
                    message: 'Email address already exists'
                });
            }

            if (!req.body.country) { // required
                invalid_inputs.push({
                    name: 'country',
                    message: 'Input required'
                });

            } else if (!validator.isISO31661Alpha2(req.body.country)) {
                console.log(validator.isISO31661Alpha2(req.body.country))
                invalid_inputs.push({
                    name: 'country',
                    message: 'Invalid input'
                });

            } else if (!await account_model.countrySupported(req.body.country)) {
                invalid_inputs.push({
                    name: 'country',
                    message: 'Service not available in your country'
                });
            }

            if (req.body.phone_number) { // optional
                if (
                    !(/^\+[1-9]\d{10,15}$/.test(req.body.phone_number) &&
                        isValidPhoneNumber(req.body.phone_number, req.body.country))
                ) {
                    invalid_inputs.push({
                        name: 'phone_number',
                        message: 'Invalid input'
                    });

                } else if (await account_model.phoneNumberExist(req.body.phone_number)) { // check if phone number has been used
                    invalid_inputs.push({
                        name: 'phone_number',
                        message: 'Phone number already exists'
                    });
                }
            }

            // check if the entered date of birth is valid (optional)
            if (req.body.date_of_birth && !validator.isDate(req.body.date_of_birth, { format: 'YYYY-MM-DD', strictMode: true })) {
                invalid_inputs.push({
                    name: 'date_of_birth',
                    message: 'Invalid input'
                });
            }

            let state_code = null;

            if (req.body.state) { // optional
                const state = utils.titleCaseText(req.body.state);

                // find a state that belongs to a country
                const find_state = State.getStatesOfCountry(req.body.country).find(data => data.name == state);

                if (!find_state) {
                    invalid_inputs.push({
                        name: 'state',
                        message: 'Invalid input'
                    });

                } else {
                    state_code = find_state.isoCode;
                }

                // check if city is provided
                if (!req.body.city) {
                    invalid_inputs.push({
                        name: 'city',
                        message: 'Input required'
                    });
                }
            }

            if (req.body.city && state_code) { // optional
                const city = utils.titleCaseText(req.body.city);

                // update returned value
                if (!City.getCitiesOfState(req.body.country, state_code).find(data => data.name == city)) {
                    invalid_inputs.push({
                        name: 'city',
                        message: 'Invalid input'
                    });
                }
            }

            if (req.body.address && !/^[a-z0-9\/\s,.'-]+$/i.test(req.body.address)) { // optional
                invalid_inputs.push({
                    name: 'address',
                    message: 'Address not acceptable'
                });
            }

            if (req.body.gender && !/^(MALE|FEMALE|OTHERS)$/.test(req.body.gender.toUpperCase())) { // optional
                invalid_inputs.push({
                    name: 'gender',
                    message: 'Invalid input'
                });
            }

            if (!req.body.password) { // required
                invalid_inputs.push({
                    name: 'password',
                    message: 'Input required'
                });

            } else if (!/(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[!@#$%^&*\-_+.?])(?=.{8,})/.test(req.body.password)) {
                invalid_inputs.push({
                    name: 'password',
                    message: 'Password must be at least 8 characters long. It must contain lowercase, uppercase, number, and special character'
                });
            }

            // check if there are invalid inputs
            if (invalid_inputs.length > 0) {
                throw new CustomError({
                    message: 'Invalid or missing inputs',
                    status_code: 400,
                    error_code: 1063,
                    details: {
                        fields: invalid_inputs
                    }
                });
            }

            // create user account ID
            const account_id = ULID.ulid();

            // create account
            await account_model.createAccount(account_id, req.body);

            // set returned account information
            const account = {
                account_id,
                ...req.body
            };

            // remove password from the object
            delete account.password;

            // return response
            res.status(201);
            res.json({
                success: true,
                message: 'Account created successfully',
                data: account
            });

        } catch (error) {
            console.log("Error creating account:", error);
            next(error);
        }
    }

    /**
     * Delete an account.
     */
    static async deleteAccount(req, res, next) {
        try {
            // delete an account
            await account_model.deleteAccount(req.params.account_id);

            // send response back to the client
            res.status(200);
            res.json({
                success: true,
                message: 'Account deleted successfully'
            });

        } catch (error) {
            next(error);
        }
    }

    /**
     * Get list of an account.
     * 
     */
    static async getAccounts(req, res, next) {
        try {
            // check if the client can access this endpoints
            if (req.access_token.possession == 'own') {
                throw new CustomError({
                    message: 'Not authorized',
                    status_code: 403,
                    error_code: 1008,
                    details: {}
                });
            }

            // default query fields
            let default_fields = [
                'account_id',
                'account_type',
                'last_name',
                'first_name',
                'middle_name',
                'username',
                'phone_number',
                'email_address',
                'date_of_birth',
                'country',
                'state',
                'city',
                'address',
                'profile_picture',
                'profile_picture_frame',
                'gender',
                'created_time',
                'updated_time'
            ];

            // default pagination
            const default_pagination = {
                cursor: null,
                direction: 'next',
                limit: 500
            };

            if (req.query.fields) { // check if fields is specified
                const request_fields = req.query.fields.split(',');

                // check if fields contains unknown field
                if (!utils.validateAPIQueryFields(default_fields, request_fields)) {
                    throw new CustomError({
                        message: 'Unknown field(s)',
                        status_code: 400,
                        error_code: 1085,
                        details: {}
                    });
                }

                default_fields = request_fields;
            }

            // check if client want to paginate through the data
            if (req.query.next_cursor) {
                // check if the pagination is valid
                if (!/^[0-9A-Z]{26}$/i.test(req.query.next_cursor)) {
                    throw new CustomError({
                        message: 'Invalid next_cursor',
                        status_code: 400,
                        error_code: 1086,
                        details: {}
                    });
                }

                // set the pagination
                default_pagination.cursor = req.query.next_cursor;

            } else if (req.query.prev_cursor) {
                // check if the pagination is valid
                if (!/^[0-9A-Z]{26}$/i.test(req.query.prev_cursor)) {
                    throw new CustomError({
                        message: 'Invalid prev_cursor',
                        status_code: 400,
                        error_code: 1086,
                        details: {}
                    });
                }

                // set the pagination
                default_pagination.cursor = req.query.prev_cursor;
                default_pagination.direction = 'prev';
            }

            if (req.query.limit) { // check if limit is specified
                // check if limit is a valid number
                if (!(parseInt(req.query.limit) > 0)) {
                    throw new CustomError({
                        message: "Invalid limit",
                        status_code: 400,
                        error_code: 1085,
                        details: {}
                    });

                } else if (parseInt(req.query.limit) > default_pagination.limit) { // limit cannot be greater than default value
                    throw new CustomError({
                        message: `Limit cannot be more than ${default_pagination.limit}`,
                        status_code: 400,
                        error_code: 1085,
                        details: {}
                    });
                }

                default_pagination.limit = parseInt(req.query.limit);
            }

            // check if the "profile_picture" is in the fields
            if (default_fields.includes('profile_picture')) {
                // concatenate base URL to profile picture
                default_fields[default_fields.indexOf('profile_picture')] =
                    `CONCAT('${gConfig.AWS_DISTRIBUTION_DOMAIN_NAME}/', profile_picture) AS profile_picture`;
            }

            // get users account information
            const results = await account_model.getAccounts(default_fields, default_pagination);

            // response back to the client
            res.status(200);
            res.json({
                success: true,
                data: results.accounts,
                metadata: {
                    pagination: {
                        next_cursor: results.next_cursor,
                        prev_cursor: results.prev_cursor
                    },
                    limit: default_pagination.limit,
                    retrieved_count: results.accounts.length,
                    total_count: results.row_count
                }
            });

        } catch (error) {
            next(error);
        }
    }

    /**
     * Get an account.
     * 
     */
    static async getAccount(req, res, next) {
        try {
            // default query fields
            let default_fields = [
                'account_id',
                'account_type',
                'last_name',
                'first_name',
                'middle_name',
                'username',
                'phone_number',
                'email_address',
                'date_of_birth',
                'country',
                'state',
                'city',
                'address',
                'profile_picture',
                'profile_picture_frame',
                'gender',
                'verifications',
                'created_time',
                'updated_time'
            ];

            if (req.query.fields) { // check if fields is specified
                const request_fields = req.query.fields.split(',');

                // check if fields contains unknown name
                if (!utils.validateAPIQueryFields(default_fields, request_fields)) {
                    throw new CustomError({
                        message: 'Unknown field(s)',
                        status_code: 400,
                        error_code: 1085,
                        details: {}
                    });
                }

                default_fields = request_fields;
            }

            // check if the verifications exist
            const retrieve_verifications = default_fields.includes('verifications');

            // remove verifications field from default_fields if present
            const fields_to_query = retrieve_verifications
                ? default_fields.filter(field => field !== 'verifications')
                : [...default_fields];

            // check if the "profile_picture" is in the fields
            if (fields_to_query.includes('profile_picture')) {
                // concatenate base URL to profile picture
                fields_to_query[fields_to_query.indexOf('profile_picture')] =
                    `CONCAT('${gConfig.AWS_DISTRIBUTION_DOMAIN_NAME}/', profile_picture) AS profile_picture`;
            }

            // get account information
            const account = await account_model.getAccountById(req.params.account_id, fields_to_query);

            // check if account exist
            if (!account) {
                // send response back to the client
                res.status(404);
                res.json({
                    success: false,
                    error: {
                        code: 1065,
                        message: 'Account cannot be found',
                        details: {}
                    }
                });

                return;
            }

            // user can only access their resources if the possession is "own"
            if (req.access_token.possession == 'own') {
                if (!(req.params.account_id == req.access_token.account_id)) {
                    res.status(403);
                    res.json({
                        success: false,
                        error: {
                            code: 1008,
                            message: 'Not authorized',
                            details: {}
                        }
                    });

                    return;
                }
            }

            // check to retrieve verifications
            if (retrieve_verifications) {
                const verifications = await account_model.getAccountVerificationStatus(req.params.account_id);

                const status = {
                    '0': 'NOT_VERIFIED',
                    '1': 'VERIFIED',
                    '-1': 'VERIFICATION_FAILED'
                };

                // add the verification status
                account.verifications = [
                    {
                        type: 'PHONE_NUMBER',
                        status: status[String(verifications.phone_number)]
                    },
                    {
                        type: 'EMAIL_ADDRESS',
                        status: status[String(verifications.email_address)]
                    }
                ];
            }

            // maintain the other the fields are specified
            const response_data = {};

            for (const field of default_fields) {
                response_data[field] = account[field]
            }

            // response back to the client
            res.status(200);
            res.json({
                success: true,
                data: response_data
            });

        } catch (error) {
            next(error);
        }
    }

    /**
     * Update an account.
     * 
     */
    static async updateAccount(req, res, next) {
        try {
            // get account's information
            const account = await account_model.getAccountById(
                req.params.account_id, ['*']
            );

            // check if the account exist
            if (account == null) {
                throw new CustomError({
                    message: 'Account does not exist',
                    status_code: 404,
                    error_code: 1065,
                    details: {}
                });
            }

            // user can only access their resources if the possession is "own"
            if (req.access_token.possession == 'own') {
                if (!(account.account_id == req.access_token.account_id)) {
                    throw new CustomError({
                        message: 'Not authorized',
                        status_code: 403,
                        error_code: 1008,
                        details: {}
                    });
                }
            }

            const invalid_inputs = []; // user's invalid input
            const update_account = { fields: [], values: [] };
            const update_account_cvs = { fields: [], values: [] }; // update user's contact verification status
            const update_login_credentials = { fields: [], values: [] };

            // check if all the provided fields are valid
            if (req.body.last_name) {
                // set database column name and value
                update_account.fields.push('last_name');
                update_account.values.push(utils.titleCaseText(req.body.last_name));

                // update returned value
                account.last_name = utils.titleCaseText(req.body.last_name);

                if (!/^[a-z ,.'-]+$/i.test(req.body.last_name)) {
                    invalid_inputs.push({
                        name: 'last_name',
                        message: 'Invalid input'
                    });
                }
            }

            if (req.body.first_name) {
                // set database column name and value
                update_account.fields.push('first_name');
                update_account.values.push(utils.titleCaseText(req.body.first_name));

                // update returned value
                account.first_name = utils.titleCaseText(req.body.first_name);

                if (!/^[a-z ,.'-]+$/i.test(req.body.first_name)) {
                    invalid_inputs.push({
                        name: 'first_name',
                        message: 'Invalid input'
                    });
                }
            }

            if (req.body.middle_name) {
                // set database column name and value
                update_account.fields.push('middle_name');
                update_account.values.push(utils.titleCaseText(req.body.middle_name));

                // update returned value
                account.middle_name = utils.titleCaseText(req.body.middle_name);

                if (!/^[a-z ,.'-]+$/i.test(req.body.middle_name)) {
                    invalid_inputs.push({
                        name: 'middle_name',
                        message: 'Invalid input'
                    });
                }
            }

            // check if phone number will be updated
            if (req.body.phone_number && req.body.phone_number !== account.phone_number) {
                // set database column name and value
                update_account.fields.push('phone_number');
                update_account.values.push(req.body.phone_number);
                update_account_cvs.fields.push('phone_number');
                update_account_cvs.values.push(0);

                // update returned value
                account.phone_number = req.body.phone_number;

                // check if the phone number is valid
                if (
                    !(/^\+[1-9]\d{10,15}$/.test(req.body.phone_number) &&
                        isValidPhoneNumber(req.body.phone_number, account.country))) {
                    invalid_inputs.push({
                        name: 'phone_number',
                        message: 'Invalid input'
                    });

                } else if (await account_model.phoneNumberExist(req.body.phone_number)) {
                    // phone number is already claimed
                    invalid_inputs.push({
                        name: 'phone_number',
                        message: 'Phone number has been claimed'
                    });
                }
            }

            // check if emaill address will be updated
            if (req.body.email_address && req.body.email_address !== account.email_address) {
                // set database column name and data
                update_account.fields.push('email_address');
                update_account.values.push(req.body.email_address);
                update_account_cvs.fields.push('email_address');
                update_account_cvs.values.push(0);

                // generate hash of 40 characters length from user's email address
                const email_hash = crypto.createHash("sha1").update(req.body.email_address, "binary").digest("hex");

                update_login_credentials.fields.push('email_address_hash');
                update_login_credentials.values.push(email_hash);

                // update returned value
                account.email_address = req.body.email_address;

                // check if user's email address is valid
                if (!validator.isEmail(req.body.email_address)) {
                    invalid_inputs.push({
                        name: 'email_address',
                        message: 'Email address not acceptable'
                    });

                } else if (await account_model.emailAddressExist(req.body.email_address)) {
                    // email address is already claimed
                    invalid_inputs.push({
                        name: 'email_address',
                        message: 'Email address already exists'
                    });
                }
            }

            if (req.body.date_of_birth) {
                // set database column name and value
                update_account.fields.push('date_of_birth');
                update_account.values.push(req.body.date_of_birth);

                // update returned value
                account.date_of_birth = req.body.date_of_birth;

                if (!validator.isDate(req.body.date_of_birth, { format: 'YYYY-MM-DD', strictMode: true })) {
                    invalid_inputs.push({
                        name: 'date_of_birth',
                        message: 'Invalid input'
                    });
                }
            }

            let state_code = null;

            if (req.body.state) {
                // set database column name and value
                update_account.fields.push('state');
                update_account.values.push(utils.titleCaseText(req.body.state));

                // update returned value
                account.state = utils.titleCaseText(req.body.state);
                // find a state that belongs to a country
                const find_state = State.getStatesOfCountry(account.country).find(data => data.name.toLocaleLowerCase() == account.state.toLocaleLowerCase());
                if (!find_state) {
                    invalid_inputs.push({
                        name: 'state',
                        message: 'Invalid input'
                    });

                } else {
                    state_code = find_state.isoCode;
                }

                // check if city is provided
                if (!req.body.city) {
                    invalid_inputs.push({
                        name: 'city',
                        message: 'Input required'
                    });
                }
            }

            if (req.body.city && state_code) {
                // set database column name and value
                update_account.fields.push('city');
                update_account.values.push(utils.titleCaseText(req.body.city));

                // update returned value
                account.city = utils.titleCaseText(req.body.city);

                if (!City.getCitiesOfState(account.country, state_code).find(data => data.name == account.city)) {
                    invalid_inputs.push({
                        name: 'city',
                        message: 'Invalid input'
                    });
                }
            }

            if (req.body.address) {
                // set database column name and value
                update_account.fields.push('address');
                update_account.values.push(req.body.address);

                // update returned value
                account.address = req.body.address;

                if (!/^[a-z0-9\/\s,.'-]+$/i.test(req.body.address)) {
                    invalid_inputs.push({
                        name: 'address',
                        message: 'Address not acceptable'
                    });
                }
            }

            if (req.body.gender) {
                // set database column name and value
                update_account.fields.push('gender');
                update_account.values.push(utils.titleCaseText(req.body.gender));

                // update returned value
                account.gender = req.body.gender.toUpperCase();

                if (!/^(MALE|FEMALE|OTHERS)$/.test(account.gender)) {
                    invalid_inputs.push({
                        name: 'gender',
                        message: 'Invalid input'
                    });
                }
            }

            // check if input contains error
            if (invalid_inputs.length > 0) {
                throw new CustomError({
                    message: "Invalid update input(s)",
                    status_code: 400,
                    error_code: 1063,
                    details: {
                        fields: invalid_inputs
                    }
                });
            }

            // check if there is data to update
            if (update_account.fields.length < 1) {
                throw new CustomError({
                    message: "No update input is provided",
                    status_code: 400,
                    error_code: 1063,
                    details: {}
                });
            }

            // apply all the update
            await Promise.all([
                account_model.updateAccountById(
                    req.params.account_id,
                    update_account.fields,
                    update_account.values
                ),
                update_account_cvs.values.length > 0 ? account_model.updateAccountVerificationStatus(
                    req.params.account_id,
                    update_account_cvs.fields,
                    update_account_cvs.values

                ) : Promise.resolve(),
                update_login_credentials.values.length > 0 ? account_model.updateAccountLoginPassword(
                    req.params.account_id,
                    update_login_credentials.fields,
                    update_login_credentials.values

                ) : Promise.resolve()
            ]);

            // remove unneeded data before returning
            delete account.account_type;
            delete account.email_address_hash;
            delete account.profile_picture;
            delete account.language;
            delete account.role;
            delete account.created_time;
            delete account.updated_time;

            // return response to client
            res.status(200);
            res.json({
                success: true,
                data: account
            });

        } catch (error) {
            next(error);
        }
    }

    /**
     * Request for phone number verification.
     * 
     */
    static async requestPhoneNumberVerification(req, res, next) {
        try {
            // Fetch phone number and account verification status
            const [account_info, account_verification_status] = await Promise.all([
                account_model.getAccountById(req.params.account_id, ['phone_number']),
                account_model.getAccountVerificationStatus(req.params.account_id)
            ]);
    
            // Check if account exists
            if (!account_info) {
                throw new CustomError({
                    message: 'Account not found',
                    status_code: 404,
                    error_code: 1065,
                    details: {}
                });
            }
    
            const invalid_inputs = []; // Array to hold invalid inputs
    
            // Validate channel input
            if (!req.body.channel) {
                invalid_inputs.push({
                    name: 'channel',
                    message: 'Input required'
                });
            } else if (!['sms', 'call'].includes(req.body.channel)) {
                invalid_inputs.push({
                    name: 'channel',
                    message: 'Channel must be either sms or call'
                });
            }
    
            // Validate language code (if provided)
            if (req.body.language_code && !validator.isISO6391(req.body.language_code)) {
                invalid_inputs.push({
                    name: 'language_code',
                    message: 'Invalid input'
                });
            } else if (req.body.language_code && !await account_model.languageSupported(req.body.language_code)) {
                invalid_inputs.push({
                    name: 'language_code',
                    message: 'Language not supported'
                });
            }
    
            // Check for invalid inputs
            if (invalid_inputs.length > 0) {
                throw new CustomError({
                    message: 'Invalid or missing inputs',
                    status_code: 400,
                    error_code: 1063,
                    details: { fields: invalid_inputs }
                });
            }
    
            // Check if the phone number exists
            if (!account_info.phone_number) {
                throw new CustomError({
                    message: 'Phone number does not exist',
                    status_code: 400,
                    error_code: 1064,
                    details: {}
                });
            }
    
            // Check if phone number is already verified
            if (account_verification_status.phone_number === 1) {
                throw new CustomError({
                    message: 'Phone number already verified',
                    status_code: 409,
                    error_code: 1066,
                    details: {}
                });
            }
    
            // Retry logic
            const retryKey = `retry-count-${req.params.account_id}`;
            const verificationKey = `phone-verifications-${req.params.account_id}`;
            const baseExpiry = 30; // Base delay in seconds
            const maxExpiry = 120; // Maximum delay in seconds
            const maxRetries = 4; // Maximum allowed retries
    
            // Fetch retry count and TTL
            let retryCount = await gRedisClient.get(retryKey);
            retryCount = retryCount ? parseInt(retryCount, 10) : 0;
    
            const ttl = await gRedisClient.ttl(retryKey);
    
            if (retryCount >= maxRetries) {
                // If maximum retries are reached, inform the user when they can retry
                throw new CustomError({
                    message: 'Maximum retries reached. Please try again later.',
                    status_code: 429,
                    error_code: 1067,
                    details: {
                        retry_after: ttl > 0 ? ttl : maxExpiry // Time to wait in seconds
                    }
                });
            }
    
            // Calculate the new expiration time (progressively increasing)
            const newExpiry = Math.min(baseExpiry * (retryCount + 1), maxExpiry);
    
            // Check for existing phone verification and remaining retry time
            const verification = await gRedisClient.get(verificationKey);
            if (verification) {
                const remainingRetryTime = ttl > 0 ? ttl : newExpiry; // Time left before retry
                throw new CustomError({
                    message: 'Phone number verification already requested',
                    status_code: 409,
                    error_code: 1066,
                    details: {
                        retry_after: remainingRetryTime,
                        current_retry_count: retryCount,
                        next_retry_in: remainingRetryTime
                    }
                });
            }
    
            // Increment the retry count and set the expiration
            await gRedisClient.set(retryKey, retryCount + 1, { EX: newExpiry });
    
            // Determine language
            let selected_language = req.body.language_code || await account_model.getLanguageCode(account_info.language);
    
            // Generate verification ID and save in Redis
            const verification_id = ULID.ulid();
            const verification_timeout = 60 * 5; // 5 minutes
            await gRedisClient.set(verificationKey, verification_id, { EX: verification_timeout });
    
            // Send verification via Twilio
            const client = twilio(gConfig.TWILIO_ACCOUNT_SID, gConfig.TWILIO_AUTH_TOKEN);
            const verificationResponse = await client.verify.v2.services(gConfig.TWILIO_SERVICE_ID).verifications.create({
                to: account_info.phone_number,
                channel: req.body.channel,
                locale: selected_language
            });
    
            if (verificationResponse.status === "pending") {
                // Return success response
                return res.status(200).json({
                    success: true,
                    message: 'Verification code sent successfully',
                    data: {
                        verification_id,
                        expires_in: verification_timeout,
                        retry_count: retryCount + 1,
                        next_retry_in: newExpiry // Time before the user can retry
                    }
                });
            }
    
            throw new CustomError({
                message: "Verification code can't be sent due to an error",
                status_code: 500,
                error_code: 1901,
                details: {}
            });
        } catch (error) {
            next(error);
        }
    }
    
    

    /**
     * Verify phone number.
     * 
     */
    static async verifyPhoneNumber(req, res, next) {
        try {
            // get phone number and account verification status
            const account_info = await account_model.getAccountById(
                req.params.account_id,
                ['phone_number']
            );
            console.log("Account info", account_info);
            // check if account exists
            if (!account_info) {
                throw new CustomError({
                    message: 'Account not found',
                    status_code: 404,
                    error_code: 1065,
                    details: {}
                });
            }

            const invalid_inputs = []; // array to hold invalid inputs

            if (!req.body.verification_id) { // required
                invalid_inputs.push({
                    name: 'verification_id',
                    message: 'Input required'
                });

            } else if (!/^[0-9A-Za-z]{26}$/.test(req.body.verification_id)) {
                invalid_inputs.push({
                    name: 'verification_id',
                    message: 'Invalid verification ID'
                });
            }

            if (!req.body.verification_code) { // required
                invalid_inputs.push({
                    name: 'verification_code',
                    message: 'Input required'
                });

            } else if (!/^[0-9]{6}$/.test(req.body.verification_code)) {
                invalid_inputs.push({
                    name: 'verification_code',
                    message: 'Invalid verification code'
                });
            }

            // check if there are invalid inputs
            if (invalid_inputs.length > 0) {
                throw new CustomError({
                    message: 'Invalid or missing inputs',
                    status_code: 400,
                    error_code: 1063,
                    details: {
                        fields: invalid_inputs
                    }
                });
            }

            // retrieve saved verification ID from redis
            const verification_id = await gRedisClient.get(`phone-verifications-${req.params.account_id}`);
            console.log("Verification id", verification_id);
            // check if verification ID is valid
            if (!(verification_id && verification_id === req.body.verification_id)) {
                throw new CustomError({
                    message: 'Invalid verification ID',
                    status_code: 400,
                    error_code: 1062,
                    details: {}
                });
            }

            // initiate twilio phone number verification
            const client = twilio(gConfig.TWILIO_ACCOUNT_SID, gConfig.TWILIO_AUTH_TOKEN);

            // verify phone number
            client.verify.v2.services(gConfig.TWILIO_SERVICE_ID).verificationChecks.create({
                to: account_info.phone_number,
                code: req.body.verification_code
            }).then(async (verification) => {
                console.log("Verification returned", verification);
                if (!verification.valid) {
                    throw new CustomError({
                        message: "Invalid verification Code!",
                        status_code: 429,
                        error_code: 1062, // Use a custom error code for better identification.
                        details: {}
                    });
                }
                // check if verification code is valid
                if (verification.status === "approved") {
                    await gRedisClient.del(`retry-count-${req.params.account_id}`)
                    // update account verification status
                    account_model.updateAccountVerificationStatus(
                        req.params.account_id,
                        ['phone_number'],
                        [1]
                    );

                    // return response to client
                    res.status(200);
                    res.json({
                        success: true,
                        message: 'Phone number verified successfully'
                    });

                    return;
                }

                if (verification.status === "pending") {
                    console.log('Verification pending....')
                    throw new CustomError({
                        message: "Verification code already sent or is invalid!",
                        status_code: 429,
                        error_code: "VERIFICATION_CODE_ALREADY_SENT", // Use a custom error code for better identification.
                        details: {
                            next_attempt_in: "60 seconds", // Provide context, e.g., when they can try again.
                            hint: "Please wait before requesting another code." // Optional: helpful info for the user.
                        }
                    });

                }

                // check if verification code has expired
                if (verification.status === "canceled") {
                    // error response to client
                    throw new CustomError({
                        message: "Verification code has expired",
                        status_code: 400,
                        error_code: 1067,
                        details: {}
                    });
                }

                // error response to client
                throw new CustomError({
                    message: "Invalid verification code",
                    status_code: 400,
                    error_code: 1062,
                    details: {}
                });

            }).catch(_ => {
                throw new CustomError({
                    message: "Invalid verification code",
                    status_code: 400,
                    error_code: 1062,
                    details: {}
                });
            });

        } catch (error) {
            console.log("Error verifying phone number", error)
            next(error);
        }
    }

    /**
     * Request email verification.
     * 
     */
    static async requestEmailVerification(req, res, next) {
        try {
            // Fetch email address and account verification status
            const [account_info, account_verification_status] = await Promise.all([
                account_model.getAccountById(req.params.account_id, ['email_address']),
                account_model.getAccountVerificationStatus(req.params.account_id)
            ]);
    
            // Check if account exists
            if (!account_info) {
                throw new CustomError({
                    message: 'Account not found',
                    status_code: 404,
                    error_code: 1065,
                    details: {}
                });
            }
    
            const invalid_inputs = []; // Array to hold invalid inputs
    
            // Validate language code (if provided)
            if (req.body.language_code && !validator.isISO6391(req.body.language_code)) {
                invalid_inputs.push({
                    name: 'language_code',
                    message: 'Invalid input'
                });
            } else if (req.body.language_code && !await account_model.languageSupported(req.body.language_code)) {
                invalid_inputs.push({
                    name: 'language_code',
                    message: 'Language not supported'
                });
            }
    
            // Check for invalid inputs
            if (invalid_inputs.length > 0) {
                throw new CustomError({
                    message: 'Invalid or missing inputs',
                    status_code: 400,
                    error_code: 1063,
                    details: { fields: invalid_inputs }
                });
            }
    
            // Check if the email address exists
            if (!account_info.email_address) {
                throw new CustomError({
                    message: 'Email address does not exist',
                    status_code: 400,
                    error_code: 1064,
                    details: {}
                });
            }
    
            // Check if email is already verified
            if (account_verification_status.email_address === 1) {
                throw new CustomError({
                    message: 'Email address already verified',
                    status_code: 409,
                    error_code: 1066,
                    details: {}
                });
            }
    
            // Retry logic
            const retryKey = `email-retry-count-${req.params.account_id}`;
            const verificationKey = `email-verifications-${req.params.account_id}`;
            const baseExpiry = 30; // Base delay in seconds
            const maxExpiry = 120; // Maximum delay in seconds
            const maxRetries = 4; // Maximum allowed retries
    
            // Fetch retry count and TTL
            let retryCount = await gRedisClient.get(retryKey);
            retryCount = retryCount ? parseInt(retryCount, 10) : 0;
    
            const ttl = await gRedisClient.ttl(retryKey);
    
            if (retryCount >= maxRetries) {
                // If maximum retries are reached, inform the user when they can retry
                throw new CustomError({
                    message: 'Maximum retries reached. Please try again later.',
                    status_code: 429,
                    error_code: 1067,
                    details: {
                        retry_after: ttl > 0 ? ttl : maxExpiry // Time to wait in seconds
                    }
                });
            }
    
            // Calculate the new expiration time (progressively increasing)
            const newExpiry = Math.min(baseExpiry * (retryCount + 1), maxExpiry);
    
            // Increment the retry count and set the expiration
            await gRedisClient.set(retryKey, retryCount + 1, { EX: newExpiry });
    
            // Check for existing email verification
            const verification = await gRedisClient.get(verificationKey);
            if (verification) {
                throw new CustomError({
                    message: 'Email address verification already requested',
                    status_code: 409,
                    error_code: 1066,
                    details: {}
                });
            }
    
            // Determine language
            let selected_language = req.body.language_code || await account_model.getLanguageCode(account_info.language);
    
            // Generate verification code and save in Redis
            const verification_code = crypto.randomInt(100000, 999999 + 1); // Generate six-digit verification code
            const verification_id = ULID.ulid(); // Create verification ID
            const verification_timeout = 60 * 5; // 5 minutes
            await gRedisClient.set(
                verificationKey,
                JSON.stringify({
                    id: verification_id,
                    code: verification_code
                }),
                { EX: verification_timeout }
            );
    
            // Read email verification template
            const email_template = fs.readFileSync(
                path.resolve(__basedir, `./templates/email/verification_${selected_language}.ejs`),
                { encoding: 'utf8' }
            );
    
            // Compile the template
            const template = ejs.compile(email_template);
            const html_body = template({
                logo_url: `${gConfig.AWS_DISTRIBUTION_DOMAIN_NAME}/asserts/images/groovvee_logo.png`,
                verification_code,
                year: new Date().getFullYear()
            });
    
            // Send the email using Postmark
            const client = new postmark.ServerClient(gConfig.POSTMARK_API_TOKEN);
            const email_params = {
                From: 'mailme@groovvee.com',
                To: account_info.email_address,
                Subject: 'Email Address Verification',
                HtmlBody: html_body,
                MessageStream: 'groovvee-server'
            };
            await client.sendEmail(email_params);
    
            // Return response to the client
            res.status(200).json({
                success: true,
                message: 'Verification code sent successfully',
                data: {
                    verification_id,
                    expires_in: verification_timeout,
                    retry_count: retryCount + 1,
                    next_retry_in: newExpiry // Time before the user can retry
                }
            });
        } catch (error) {
            next(error);
        }
    }
    

    /**
     * Verify email.
     * 
     */
    static async verifyEmail(req, res, next) {
        try {
            // get phone number and account verification status
            const account_info = await account_model.getAccountById(
                req.params.account_id,
                ['1']
            );

            // check if account exists
            if (!account_info) {
                throw new CustomError({
                    message: 'Account not found',
                    status_code: 404,
                    error_code: 1065,
                    details: {}
                });
            }

            // user's invalid input
            const invalid_inputs = [];

            // check if verification_id is specified
            if (!req.body.verification_id) { // required
                invalid_inputs.push({
                    field: 'verification_id',
                    message: 'Input required'
                });

            } else if (!/^[0-9A-Za-z]{26}$/.test(req.body.verification_id)) {
                invalid_inputs.push({
                    field: 'verification_id',
                    message: 'Invalid verification ID'
                });
            }

            // check if verification_code is specified
            if (!req.body.verification_code) { // required
                invalid_inputs.push({
                    field: 'verification_code',
                    message: 'Input required'
                });

            } else if (!/^[0-9]{6}$/.test(req.body.verification_code)) {
                invalid_inputs.push({
                    field: 'verification_code',
                    message: 'Invalid verification code'
                });
            }
            console.log("Invalid fields in email verification", invalid_inputs)
            // check if input contains error
            if (invalid_inputs.length > 0) {
                throw new CustomError({
                    message: 'Invalid or missing inputs',
                    status_code: 400,
                    error_code: 1063,
                    details: {
                        fields: invalid_inputs
                    }
                });
            }

            // retrieve saved verification data from Redis
            const data = await gRedisClient.get(`email-verifications-${req.params.account_id}`);

            // check if data exist
            if (!data) {
                throw new CustomError({
                    message: 'Verification ID has expired or does not exist.',
                    status_code: 400,
                    code: 1067,
                    details: {}
                });
            }
            console.log("Email verification data", JSON.parse(data));
            // parse the data
            const verification = JSON.parse(data);

            // check if verification ID is valid
            if (!(verification.id === req.body.verification_id)) {
                throw new CustomError({
                    message: 'Invalid verification ID',
                    status_code: 400,
                    code: 1062,
                    details: {}
                });
            }
            console.log("Verifications equal?", verification.code, "=", req.body.verification_code, "?==", verification.code === req.body.verification_code)
            // verify customer's email address
            if (Number(verification.code) === Number(req.body.verification_code)) {
                // update account verification status
                account_model.updateAccountVerificationStatus(
                    req.params.account_id,
                    ['email_address'],
                    [1]
                );

                // return response to client
                res.status(200);
                res.json({
                    success: true,
                    message: 'Email address verified successfully'
                });

                return;
            }
            // return response to client
            res.status(400);
            res.json({
                success: false,
                error: {
                    code: 1062,
                    message: 'Invalid verification code',
                    details: {}
                }
            });

        } catch (error) {
            next(error);
        }
    }

    /**
     * Get Account's verification status.
     */
    static async verificationStatus(req, res, next) {
        try {
            // get account verification status
            const account_ver_status = await account_model.getAccountVerificationStatus(req.params.account_id);

            // check if the account exist
            if (account_ver_status == null) {
                throw new CustomError({
                    message: 'Account does not exist',
                    status_code: 404,
                    error_code: 1065,
                    details: {}
                });
            }

            // user can only access their resources if the possession is "own"
            if (req.access_token.possession == 'own') {
                if (!(account_ver_status.account_id == req.access_token.account_id)) {
                    res.status(403);
                    res.json({
                        error: {
                            code: 1008,
                            message: 'Not authorized',
                            details: {}
                        }
                    });

                    return;
                }
            }

            const status = {
                '0': 'NOT_VERIFIED',
                '1': 'VERIFIED',
                '-1': 'VERIFICATION_FAILED'
            };

            // prepare the verification status
            const verifications = [
                {
                    type: 'PHONE_NUMBER',
                    status: status[String(account_ver_status.phone_number)]
                },
                {
                    type: 'EMAIL_ADDRESS',
                    status: status[String(account_ver_status.email_address)]
                }
            ];

            // return response to client
            res.status(200);
            res.json({
                success: true,
                data: {
                    verifications
                }
            });

        } catch (error) {
            next(error);
        }
    }

    /**
     * Upload account profile picture.
     * 
     * This method returned a signed URL to the client which is used to 
     * upload the profile picture directly to S3 bucket.
     * 
     */
    static async uploadProfilePicture(req, res, next) {
        try {
            // get existing profile picture
            const account = await account_model.getAccountById(
                req.params.account_id,
                ['profile_picture']
            );

            // check if the account exist
            if (account == null) {
                throw new CustomError({
                    message: 'Account does not exist',
                    status_code: 404,
                    error_code: 1065,
                    details: {}
                });
            }

            // list of supported image types
            const supported_image_types = [
                'image/jpeg',
                'image/jpg',
                'image/png',
                'image/webp'
            ];

            const invalid_inputs = []; // array to hold invalid inputs

            if (!req.body.metadata) { // required
                invalid_inputs.push({
                    name: 'metadata',
                    message: 'Input required'
                });

            } else if (!req.body.metadata.type) {
                invalid_inputs.push({
                    name: 'metadata.type',
                    message: 'Input required'
                });
            } else if (!req.body.metadata.frame) {
                invalid_inputs.push({
                    name: 'metadata.frame',
                    message: "Input required"
                })
            } else if (!supported_image_types.includes(req.body.metadata.type)) {
                invalid_inputs.push({
                    name: 'metadata.type',
                    message: 'Unsupported image type'
                });
            }

            // check if there are invalid inputs
            if (invalid_inputs.length > 0) {
                throw new CustomError({
                    message: 'Invalid or missing inputs',
                    status_code: 400,
                    error_code: 1063,
                    details: {
                        fields: invalid_inputs
                    }
                });
            }

            // check if account has existing profile picture
            if (account.profile_picture) {
                // delete existing profile picture
                await s3Client.send(new DeleteObjectCommand({
                    Bucket: gConfig.AWS_OUTPUT_BUCKET_NAME,
                    Key: account.profile_picture
                }));
            }

            // get file extension
            const file_extension = req.body.metadata.type.split('/')[1];

            // set object name
            const object_name = `${req.params.account_id}/resize-profile/default-${uuidv4().replaceAll('-', '')}.${file_extension}`;

            // save the object name to database
            await account_model.updateAccountById(
                req.params.account_id,
                ['profile_picture', 'profile_picture_frame'],
                [object_name, req.body.metadata.frame]
            );

            // set up the conditions for the upload
            const conditions = [
                ['content-length-range', 0, 2097152], // restrict uploaded image size to 2MB
                ['starts-with', '$Content-Type', req.body.metadata.type] // content type restrictions
            ];

            // define the parameters for the getSignedUrl method
            const params = {
                Bucket: gConfig.AWS_OUTPUT_BUCKET_NAME,
                Fields: {
                    'Content-Type': req.body.metadata.type
                },
                Key: object_name,
                Expires: 10 * 60, // signed URL expires in 10 minutes
                Conditions: conditions
            };

            // create signed URL
            const presigned_post = await createPresignedPost(s3Client, params);

            // return response to client
            res.status(200);
            res.json({
                success: true,
                data: {
                    presigned_post,
                    profile_picture: `${gConfig.AWS_DISTRIBUTION_DOMAIN_NAME}/${object_name}`
                }
            });

        } catch (error) {
            next(error);
        }
    }

    /**
     * Change account password.
     * 
    */
    static async changePassword(req, res, next) {
        try {
            // get account login password
            const password = await account_model.getAccountLoginPassword(req.params.account_id);

            // check if the account exist
            if (password == null) {
                throw new CustomError({
                    message: 'Account does not exist',
                    status_code: 404,
                    error_code: 1065,
                    details: {}
                });
            }

            const invalid_inputs = []; // array to hold invalid inputs

            if (!req.body.current_password) { // required
                invalid_inputs.push({
                    name: 'current_password',
                    message: 'Input required'
                });
            }

            if (!req.body.password) { // required
                invalid_inputs.push({
                    name: 'password',
                    message: 'Input required'
                });

            } else if (!/(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[!@#$%^&*\-_+.?])(?=.{8,})/.test(req.body.password)) {
                invalid_inputs.push({
                    name: 'password',
                    message: 'Password must be at least 8 characters long. It must contain lowercase, uppercase, number, and special character'
                });
            }

            // check if there are invalid inputs
            if (invalid_inputs.length > 0) {
                throw new CustomError({
                    message: 'Invalid or missing inputs',
                    status_code: 400,
                    error_code: 1063,
                    details: {
                        fields: invalid_inputs
                    }
                });
            }

            // check if the current password is valid
            if (!await bcrypt.compare(req.body.current_password, password)) {
                throw new CustomError({
                    message: 'Invalid current password',
                    status_code: 400,
                    error_code: 1042,
                    details: {}
                });
            }

            // hash the new password
            const hashed_password = await bcrypt.hash(req.body.password, 10);

            // update login password and reset OAuth 2.0 refresh access token
            await Promise.all([
                account_model.updateAccountLoginPassword(
                    req.params.account_id,
                    ['password'],
                    [hashed_password]
                ),
                account_model.resetOAuthRefreshAccessToken(req.params.account_id)
            ]);

            // return response to client
            res.status(200);
            res.json({
                success: true,
                message: 'Password changed successfully'
            });

        } catch (error) {
            next(error);
        }
    }

    /**
     * Request for password reset.
     * 
     */
    static async requestPasswordReset(req, res, next) {
        try {
            const invalid_inputs = []; // array to hold invalid inputs

            if (!req.body.email_address) { // required
                invalid_inputs.push({
                    name: 'email_address',
                    message: 'Input required'
                });

            } else if (!validator.isEmail(req.body.email_address)) {
                invalid_inputs.push({
                    name: 'email_address',
                    message: 'Invalid input'
                });

            } else if (!await account_model.emailAddressExist(req.body.email_address)) {
                invalid_inputs.push({
                    name: 'email_address',
                    message: 'Email address does not exist'
                });
            }

            // check if there are invalid inputs
            if (invalid_inputs.length > 0) {
                throw new CustomError({
                    message: 'Invalid or missing inputs',
                    status_code: 400,
                    error_code: 1063,
                    details: {
                        fields: invalid_inputs
                    }
                });
            }

            // generate hash of 40 characters length from user's email address
            const email_hash = crypto.createHash("sha1").update(req.body.email_address, "binary").digest("hex");

            // retrieve password reset ID
            const password_reset = await gRedisClient.get(`reset-password-${email_hash}`);

            // check if reset password has been requested before
            if (password_reset) {
                throw new CustomError({
                    message: 'Password reset already requested',
                    status_code: 400,
                    error_code: 1066,
                    details: {}
                });
            }

            const password_reset_id = ULID.ulid(); // generate password reset ID
            const reset_timeout = 5 * 60; // 5 minutes

            // generate six digit verification code
            const verification_code = Math.floor(100000 + Math.random() * 999999);

            // reset password data
            const reset_password_data = JSON.stringify({
                verification_code: verification_code,
                email_address: req.body.email_address,
                account_id: 'DATA_HERE'
            });

            // set reset password data in redis
            await gRedisClient.multi()
                .set(`reset-password-${email_hash}`, 'requested', { EX: reset_timeout })
                .set(`reset-password-${password_reset_id}`, reset_password_data, { EX: reset_timeout })
                .exec();

            const language = account_model.getUserPreferedlanguageByEmail(email_hash);

            // send verification code to users email address
            // code here

            // return response back to client
            res.status(200);
            res.json({
                success: true,
                message: 'Request for password reset was successful',
                data: {
                    reset_id: password_reset_id,
                    expires_in: reset_timeout
                }
            });

        } catch (error) {
            next(error);
        }
    }

    /**
     * Reset account password.
     * 
    */
    static async resetPassword(req, res, next) {
        try {
            const invalid_inputs = []; // array to hold invalid inputs

            if (!req.body.reset_id) { // required
                invalid_inputs.push({
                    name: 'reset_id',
                    message: 'Input required'
                });
            }

            if (!req.body.verification_code) { // required
                invalid_inputs.push({
                    name: 'verification_code',
                    message: 'Input required'
                });
            }

            if (!req.body.password) { // required
                invalid_inputs.push({
                    name: 'password',
                    message: 'Input required'
                });

            } else if (!/(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[!@#$%^&*\-_+.?])(?=.{8,})/.test(req.body.password)) {
                invalid_inputs.push({
                    name: 'password',
                    message: 'Password must be at least 8 characters long. It must contain lowercase, uppercase, number, and special character'
                });
            }

            // check if there are invalid inputs
            if (invalid_inputs.length > 0) {
                throw new CustomError({
                    message: 'Invalid or missing inputs',
                    status_code: 400,
                    error_code: 1063,
                    details: {
                        fields: invalid_inputs
                    }
                });
            }

            // retrieve password reset ID
            const password_reset = await gRedisClient.get(`reset-password-${req.body.reset_id}`);

            // check if reset ID is valid
            if (!password_reset) {
                throw new CustomError({
                    message: 'Invalid reset ID',
                    status_code: 400,
                    error_code: 1062,
                    details: {}
                });
            }

            // convert password reset data to object
            password_reset = JSON.parse(password_reset);

            // check if verification code is valid
            if (password_reset.verification_code !== req.body.verification_code) {
                throw new CustomError({
                    message: 'Invalid verification code',
                    status_code: 400,
                    error_code: 1062,
                    details: {}
                });
            }

            // hash the new password
            const hashed_password = await bcrypt.hash(req.body.password, 10);

            // update account login password
            await account_model.updateAccountLoginPasswordByEmail(
                password_reset.email_address,
                hashed_password
            );

            // update login password and reset OAuth 2.0 refresh access token
            await Promise.all([
                account_model.updateAccountLoginPasswordByEmail(
                    password_reset.email_address,
                    hashed_password
                ),
                account_model.resetOAuthRefreshAccessToken(password_reset.account_id)
            ]);

            // send notification to user's email address about password change
            // code here

            // return response back to client
            res.status(200);
            res.json({
                success: true,
                message: 'Password reset was successful'
            });

        } catch (error) {
            next(error);
        }
    }
    /**
     * Add a new interest for a user.
     */
    static async addInterest(req, res, next) {
        try {
            const { interest_id } = req.body;
            var { account_id } = req.params;
            const invalid_inputs = [];
            // convert "me" ID to normal ID
            if (account_id) {
                account_id = utils.transformMeId(
                    account_id,
                    req.access_token.account_id
                );
            }
            // Validate account_id
            if (!account_id) {
                invalid_inputs.push({
                    name: 'account_id',
                    message: 'Input required'
                });
            }

            // Validate interest_id
            if (!interest_id) {
                invalid_inputs.push({
                    name: 'interest_id',
                    message: 'Input required'
                });
            }

            if (invalid_inputs.length > 0) {
                throw new CustomError({
                    message: 'Invalid or missing inputs',
                    status_code: 400,
                    error_code: 1063,
                    details: { fields: invalid_inputs }
                });
            }

            // Verify the account exists
            const accountExists = await account_model.getAccountById(account_id, ["username"]); // Hypothetical function
            if (!accountExists) {
                throw new CustomError({
                    message: 'Account does not exist',
                    status_code: 404,
                    error_code: 1064
                });
            }

            // Verify the interest exists
            const interestExists = await interest_model.interestExists(interest_id); // Hypothetical function
            if (!interestExists) {
                throw new CustomError({
                    message: 'Interest does not exist',
                    status_code: 404,
                    error_code: 1065
                });
            }

            // Add the interest to the user's account
            const success = await account_model.addUserInterest(account_id, interest_id);

            if (!success) {
                throw new CustomError({
                    message: 'Failed to add interest',
                    status_code: 500,
                    error_code: 1066
                });
            }

            // Return success response
            res.status(200);
            res.json({
                success: true,
                message: 'Interest added successfully',
                data: { account_id, interest_id }
            });
        } catch (error) {
            console.error("Error adding interest:", error);
            next(error);
        }
    }

    /**
     * Get all interests for a user.
     */
    static async getInterests(req, res, next) {
        try {
            const { account_id } = req.params; // Assume account_id is passed as a route parameter
            const invalid_inputs = [];
            // convert "me" ID to normal ID
            if (req.body.account_id) {
                req.body.account_id = utils.transformMeId(
                    req.body.account_id,
                    req.access_token.account_id
                );
            }
            // Validate account_id
            if (!account_id) {
                invalid_inputs.push({
                    name: 'account_id',
                    message: 'Input required'
                });
            }

            if (invalid_inputs.length > 0) {
                throw new CustomError({
                    message: 'Invalid or missing inputs',
                    status_code: 400,
                    error_code: 1063,
                    details: { fields: invalid_inputs }
                });
            }

            // Verify the account exists
            const accountExists = await account_model.getAccountById(account_id, ["username"]); // Hypothetical function
            if (!accountExists) {
                throw new CustomError({
                    message: 'Account does not exist',
                    status_code: 404,
                    error_code: 1064
                });
            }

            // Retrieve interests
            const interests = await account_model.getUserInterests(account_id);

            // Return response
            res.status(200);
            res.json({
                success: true,
                message: 'Interests retrieved successfully',
                data: interests
            });
        } catch (error) {
            console.error("Error retrieving interests:", error);
            next(error);
        }
    }


}

// export the module
module.exports = Controller;