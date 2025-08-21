 /**
 * This middleware return access token (JWT) which grant client the 
 * permission to access protected REST API endpoints.
 * 
 * Author: Attamah Celestine .C.
 * Email: attamahcelestine@gmail.com
 * Date: 05/03/2023
 */

 const { CustomError } = require('../libraries/custom_errors');
 const crypto = require('crypto');
 const bcrypt = require('bcryptjs');
 const ULID = require('ulid');
 const jwt = require('jsonwebtoken');
 const authorize_scope = require('../libraries/authorize_scope');
 const account_model = require('../models/account');
 const client_model = require('../models/client');
 const opensearchClient = require('../database/nosql/opensearch')
 
 class Auth {
     /**
      * Using client credentials flow to generate access token.
      */
     static async #accessTokenUsingClientCredentials(req, res, next) {
         try {
             // user's invalid input
             const invalid_inputs = [];
 
             // check if all required fields are present and valid
             if (!req.body.client_id) { // required
                 invalid_inputs.push({
                     name: 'client_id',
                     message: 'Input required'
                 });
             }
 
             if (!req.body.client_secret) { // required
                 invalid_inputs.push({
                     name: 'client_secret',
                     message: 'Input required'
                 });
             }
 
             // check if input contains error
             if (invalid_inputs.length > 0) {
                 throw new CustomError({
                     message: "Missing required input", 
                     status_code: 400, 
                     error_code: 1063, 
                     details: {
                         field_errors: invalid_inputs
                     }
                 });
             }
             
             // check if client id and secret is valid
             const registered_client = await client_model.getRegisteredClient(req.body.client_id);
 
             // check if client id and secret is not valid
             if (!(registered_client && req.body.client_secret === registered_client.client_secret)) {
                 throw new CustomError({
                     message: "Invalid client id or secret", 
                     status_code: 400, 
                     error_code: 1041, 
                     details: {}
                 });
             }
 
             // check if the client disabled the authorization flow
             if (registered_client.client_credentials_enabled == 0) {
                 throw new CustomError({
                     message: "Grant type not allowed", 
                     status_code: 400, 
                     error_code: 1064, 
                     details: {}
                 });
             } 
 
             // get client scopes
             const scopes = await authorize_scope('default', registered_client.role);
 
             // access token expiration time (in seconds)
             const access_token_expires_in = Math.floor(Date.now() / 1000) + (60 * 10); // 10 minutes
 
             // create a new access token
             const access_token = jwt.sign(
                 {
                     iss: gConfig.JWT_ISSUER,
                     aud: gConfig.JWT_AUDIENCE,
                     exp: access_token_expires_in,
                     role: registered_client.role,
                     scope: scopes.join(' ')
                 },
                 gConfig.JWT_ENCRYPT_SECRET,
                 {
                     algorithm: 'HS256'
                 }
             );
 
             // return access token
             res.status(200);
             res.json({
                 success: true,
                 token_type: 'Bearer',
                 access_token: access_token,
                 expires_in: access_token_expires_in
             });
 
         } catch (error) {
             // pass the error to next middleware
             next(error);
         }
     }
 
     /**
      * Using password flow to generate access token.
      */
     static async #accessTokenUsingPassword(req, res, next) {
         try {
             // user's invalid input
             const invalid_inputs = [];
 
             // check if all required fields are present and valid
             if (!req.body.username) { // required
                 invalid_inputs.push({
                     name: 'username',
                     message: 'Input required'
                 });
             }
 
             if (!req.body.password) { // required
                 invalid_inputs.push({
                     name: 'password',
                     message: 'Input required'
                 });
             }
 
             if (!req.body.client_id) { // required
                 invalid_inputs.push({
                     name: 'client_id',
                     message: 'Input required'
                 });
             }
 
             if (!req.body.client_secret) { // required
                 invalid_inputs.push({
                     name: 'client_secret',
                     message: 'Input required'
                 });
             }
 
             if (!req.body.scope) { // required
                 invalid_inputs.push({
                     name: 'scope',
                     message: 'Input required'
                 });
             }
 
             // check if input contains error
             if (invalid_inputs.length > 0) {
                 throw new CustomError({
                     message: "Missing required input", 
                     status_code: 400, 
                     error_code: 1063, 
                     details: {
                         field_errors: invalid_inputs
                     }
                 });
             }
 
             // check if client id and secret is valid
             const registered_client = await client_model.getRegisteredClient(req.body.client_id);
 
             // check if client id and secret is not valid
             if (!(registered_client && req.body.client_secret === registered_client.client_secret)) {
                 throw new CustomError({
                     message: "Invalid client id or secret", 
                     status_code: 400, 
                     error_code: 1041, 
                     details: {}
                 });
             }
 
             // check if the client disabled the authorization flow
             if (registered_client.resource_owner_credentials_enabled == 0) {
                 throw new CustomError({
                     message: "Grant type not allowed", 
                     status_code: 400, 
                     error_code: 1064, 
                     details: {}
                 });
             }
 
             let username = req.body.username.trim();
             let login_credentials;
 
             // check if the provided username is an email address
             if (/[@]{1}[a-z]+[.]{1}[a-z]+$/i.test(username)) { // email address
                 // generate hash of 40 characters length from user's email address 
                 username = crypto.createHash("sha1").update(req.body.username, "binary").digest("hex");
 
                 // get user's account_id and password
                 login_credentials = await account_model.getAccountLoginCredentialsByEmail(
                     username, ['account_id', 'password']
                 );
 
             } else { // username
                 // get user's account_id and password
                 login_credentials = await account_model.getAccountLoginCredentialsByUsername(
                     username, ['account_id', 'password']
                 );
             }
 
             // default login data
             let login_data_obj = {
                 wait_time: 0,
                 failed_attempt: 0,
                 throttle_count: 0
             };
 
             // check if user is prevented to login until wait time expired
            //  const login_data = await gRedisClient.get(`login-${username}-${req.ip}`);
 
            //  if (login_data) {
            //      login_data_obj = JSON.parse(login_data);
 
            //      // check if user has to wait for timeout to expire
            //      if (login_data_obj.wait_time > Date.now()) {
            //          // calculate time remaining before user can login again (in seconds)
            //          const time_remaining = Math.floor((login_data_obj.wait_time - Date.now()) / 1000);
 
            //          res.status(429);
            //          res.setHeader('Retry-After', time_remaining);
            //          res.json({
            //              success: false,
            //              error: {
            //                  code: 1043,
            //                  message: 'Too many login attempts',
            //                  details: {}
            //              }
            //          });
 
            //          return;
            //      }
            //  }
 
             // check if verification is not successful
             if (!(login_credentials && await bcrypt.compare(req.body.password, login_credentials.password))) {
                 // check if user has exceeded the maximum number of failed login attempt
                 if (login_data_obj.failed_attempt >= gConfig.user_login.max_trial) {
                     // calculate wait time before user can login again (in milliseconds)
                     const wait_time = 5 * (2 ** login_data_obj.throttle_count) * 60 * 1000;
 
                     // update login data
                     login_data_obj.wait_time = Date.now() + wait_time;
                     login_data_obj.failed_attempt = 0;
                     login_data_obj.throttle_count += 1;
 
                     // save login data to redis
                    //  await gRedisClient.set(`login-${username}-${req.ip}`, JSON.stringify(login_data_obj), { EX: 60 * 60 * 24 });
 
                     // send response
                     res.status(429);
                     res.setHeader('Retry-After', Math.floor(wait_time / 1000));
                     res.json({
                         success: false,
                         error: {
                             code: 1043,
                             message: 'Too many login attempts',
                             details: {}
                         }
                     });
 
                     return;
                 }
 
                 // update login data
                 login_data_obj.failed_attempt += 1;
 
                 // save login data to redis
                //  await gRedisClient.set(`login-${username}-${req.ip}`, JSON.stringify(login_data_obj), { EX: 60 * 60 * 24 });
 
                 // send response
                 res.status(400);
                 res.json({
                     success: false,
                     error: {
                         code: 1042,
                         message: 'Invalid username or password',
                         details: {}
                     }
                 });
 
                 return;
             }
 
             // get account information
             const account_info = await account_model.getAccountById(
                 login_credentials.account_id, 
                 ['role']
             );

 
            //  const [, scopes] = await Promise.all([
            //     //  gRedisClient.del(`login-${username}-${req.ip}`), // delete login data from redis

            //      authorize_scope(req.body.scope, account_info.role) // return authorized scopes
            //  ]);

            const scopes = await authorize_scope(req.body.scope, account_info.role) 
 
             // check if no scope is authorized
             
             if (scopes.length === 0 ) { //
                 res.status(400);
                 res.json({
                     success: false,
                     error: {
                         code: 1009,
                         message: 'Unauthorized scope',
                         details: {}
                     }
                 });
 
                 return;
             }
 
             // access token expiration time (in seconds)
             const access_token_expires_in = Math.floor(Date.now() / 1000) + (60 * 10 * 60); // 10 minutes
 
             // create a new access token
             const access_token = jwt.sign(
                 {
                     iss: gConfig.JWT_ISSUER,
                     aud: gConfig.JWT_AUDIENCE,
                     exp: access_token_expires_in,
                     role: account_info.role,
                     account_id: login_credentials.account_id,
                     scope: scopes.join(' ')
                 },
                 gConfig.JWT_ENCRYPT_SECRET,
                 {
                     algorithm: 'HS256'
                 }
             );
 
             const ulid = ULID.monotonicFactory();
             const token_family_id = ulid(); // generate an ID use to group refresh token into a family
             const refresh_token_id = ulid(); // generate an ID use to identify a refresh token
 
             // create a new refresh token
             const refresh_token = jwt.sign(
                 {
                     iss: gConfig.JWT_ISSUER,
                     aud: gConfig.JWT_AUDIENCE,
                     exp: Math.floor(Date.now() / 1000) + (60 * 60 * 24 * 30), // 30 days
                     rt_id: refresh_token_id, // this is updated each time a new refresh token is created
                     tf_id: token_family_id
                 },
                 gConfig.JWT_ENCRYPT_SECRET,
                 {
                     algorithm: 'HS256'
                 }
             );
 
             // save refresh token family ID to database together with the scopes
             await account_model.saveRefreshToken(
                 token_family_id, 
                 refresh_token_id, 
                 login_credentials.account_id,
                 account_info.role,
                 scopes.join(' ')
             );
 
             // send response
             res.status(200);
             res.json({
                 success: true,
                 token_type: 'Bearer',
                 access_token: access_token,
                 expires_in: access_token_expires_in,
                 refresh_token: refresh_token
             });
             
         } catch (error) {
             // pass the error to next middleware
             next(error);
         }
     }
 
     /**
      * Refresh access token
      */
     static async #refreshAccessToken(req, res, next) {
         try {
             // user's invalid input
             const invalid_inputs = [];
 
             // check if all required fields are present and valid
             if (!req.body.refresh_token) { // required
                 invalid_inputs.push({
                     name: 'refresh_token',
                     message: 'Input required'
                 });
             }
 
             if (!req.body.client_id) { // required
                 invalid_inputs.push({
                     name: 'client_id',
                     message: 'Input required'
                 });
             }
 
             if (!req.body.client_secret) { // required
                 invalid_inputs.push({
                     name: 'client_secret',
                     message: 'Input required'
                 });
             }
 
             // check if input contains error
             if (invalid_inputs.length > 0) {
                 throw new CustomError({
                     message: "Missing required input", 
                     status_code: 400, 
                     error_code: 1063, 
                     details: {
                         fields: invalid_inputs
                     }
                 });
             }
 
             // check if client id and secret is valid
             const registered_client = await client_model.getRegisteredClient(req.body.client_id);
 
             // check if client id and secret is not valid
             if (!(registered_client && req.body.client_secret === registered_client.client_secret)) {
                 throw new CustomError({
                     message: "Invalid client id or secret", 
                     status_code: 400, 
                     error_code: 1041, 
                     details: {}
                 });
             }
 
             // check if the client disabled the authorization flow
             if (registered_client.refresh_token_enabled == 0) {
                 throw new CustomError({
                     message: "Grant type not allowed", 
                     status_code: 400, 
                     error_code: 1064, 
                     details: {}
                 });
             }
 
             // verify refresh token
             jwt.verify(
                 req.body.refresh_token, 
                 gConfig.JWT_ENCRYPT_SECRET, 
                 {
                     algorithms: ['HS256'],
                     issuer: gConfig.JWT_ISSUER,
                     audience: gConfig.JWT_AUDIENCE
                 },
                 async (error, decoded) => {
                     // check if error is not null
                     if (error) {
                         // check if error is caused by expired token
                         if (error.name == 'TokenExpiredError') {
                             // delete refresh token from database
                             await account_model.deleteRefreshToken(decoded.tf_id);
 
                             // send response
                             res.status(400);
                             res.json({
                                 success: false,
                                 error: {
                                     code: 1013,
                                     message: 'Refresh token has expired',
                                     details: {}
                                 }
                             });
 
                             return;
 
                         } else { // error is caused by invalid token
                             res.status(400);
                             res.json({
                                 success: false,
                                 error: {
                                     code: 1012,
                                     message: 'Invalid refresh token',
                                     details: {}
                                 }
                             });
 
                             return;
                         }
                     }
 
                     // retrieve refresh token from database
                     const retrieved_refresh_token = await account_model.getRefreshToken(decoded.tf_id);
 
                     // check if refresh token is not found
                     if (!retrieved_refresh_token) {
                         // send response
                         res.status(400);
                         res.json({
                             success: false,
                             error: {
                                 code: 1014,
                                 message: 'Refresh token has been revoked',
                                 details: {}
                             }
                         });
 
                         return;
                     }
 
                     // check if refresh token ID is not the same
                     if (retrieved_refresh_token.token_id != decoded.rt_id) {
                         // error is caused by using previously used refresh token
                         await account_model.deleteRefreshToken(decoded.tf_id);
 
                         // send response
                         res.status(400);
                         res.json({
                             success: false,
                             error: {
                                 code: 1014,
                                 message: 'Refresh token cannot be reused',
                                 details: {}
                             }
                         });
 
                         return;
                     }
 
                     // access token expiration time (in seconds)
                     const access_token_expires_in = Math.floor(Date.now() / 1000) + (60 * 10); // 10 minutes
 
                     // create a new access token
                     const access_token = jwt.sign(
                         {
                             iss: gConfig.JWT_ISSUER,
                             aud: gConfig.JWT_AUDIENCE,
                             exp: access_token_expires_in,
                             role: retrieved_refresh_token.role,
                             account_id: retrieved_refresh_token.account_id,
                             scope: retrieved_refresh_token.scopes
                         },
                         gConfig.JWT_ENCRYPT_SECRET,
                         {
                             algorithm: 'HS256'
                         }
                     );
 
                     // refresh token ID
                     const refresh_token_id = ULID.ulid();
 
                     // create a new refresh token
                     const refresh_token = jwt.sign(
                         {
                             iss: gConfig.JWT_ISSUER,
                             aud: gConfig.JWT_AUDIENCE,
                             exp: Math.floor(Date.now() / 1000) + (60 * 60 * 24 * 30), // 30 days
                             rt_id: refresh_token_id, // this is updated each time a new refresh token is created
                             tf_id: decoded.tf_id // token family ID
                         },
                         gConfig.JWT_ENCRYPT_SECRET,
                         {
                             algorithm: 'HS256'
                         }
                     );
 
                     // update refresh token ID in database
                     await account_model.updateRefreshTokenId(decoded.tf_id, refresh_token_id);
 
                     // send response
                     res.status(200);
                     res.json({
                         success: true,
                         token_type: 'Bearer',
                         access_token: access_token,
                         expires_in: access_token_expires_in,
                         refresh_token: refresh_token
                     });
                 }
             );
             
         } catch (error) {
             // pass the error to next middleware
             next(error);
         }
     }
 
     /**
      * OAuth 2.0 authorization endpoint.
      * 
      * Note: This flow is not completely implemented.
      */
     static async authentication(req, res, next) {
         try{
             const decode = req.access_token 
             // console.log('this is the decoded jwt:', decode);
 
             const user = await gMySQL_DB.query(
                 'SELECT * FROM accounts WHERE account_id = ? LIMIT 1',
                 [decode.account_id]
               );
 
             if(!user || user.length == 0){
                 throw new CustomError({
                     message: "User not found", 
                     status_code: 404, 
                     error_code: 4005, 
                     details: {}
                 })
             }
             req.user = user;
             next();
         }catch(error){
             next(error)
         }
     }
 
     // static async authorization(req, res, next){}
 
     /**
      * OAuth 2.0 authentication endpoint.
      */
     static async token(req, res, next) {
         try {
             // check if required grant type is provided
             if (!req.body.grant_type) {
                 throw new CustomError({
                     message: "Missing required input", 
                     status_code: 400, 
                     error_code: 4005, 
                     details: {
                         fields: [{
                             name: 'grant_type', 
                             message: 'Input required'
                         }]
                     }
                 });
             }
 
             // check if grant type is client_credentials
             if (req.body.grant_type == 'client_credentials') {
                 return Auth.#accessTokenUsingClientCredentials(req, res, next);
             }
 
             // check if grant type is password
             if (req.body.grant_type == 'password') {
                 return Auth.#accessTokenUsingPassword(req, res, next);
             }
 
             // check if grant type is refresh_token
             if (req.body.grant_type == 'refresh_token') {
                 return Auth.#refreshAccessToken(req, res, next);
             }
 
             // all other grant types are not supported
             throw new CustomError({
                 message: 'Grant type not supported',
                 status_code: 400,
                 error_code: 1064,
                 details: {}
             });
 
         } catch (error) {
             // pass the error to next middleware
             next(error);
         }
     }
 }
 
 // export functions
 module.exports = Auth;

