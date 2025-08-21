/**
 * This file contains the VerifyAccessToken class which is used to validate 
 * JWT token and attach extracted claims to request object.
 * 
 * 
 * Author: Attamah Celestine .C.
 * Email: attamahcelestine@gmail.com
 * Date: 19/04/2023
 */

const { CustomError } = require('../libraries/custom_errors');
const jwt = require('jsonwebtoken');

class VerifyAccessToken {
    /**
     * Validate JWT token and attach extracted claims to request object.
     * 
     */
    static jsonWebToken(req, res, next) {
        try {
            // get authorization header
            const auth_header = req.headers['authorization'];
            // console.log(auth_header)

            // check if authorisation header is defined
            if (!auth_header) {
                // throw error
                throw new CustomError({
                    message: "Authorization header not defined", 
                    status_code: 401, 
                    error_code: 1006, 
                    details: {}
                });
            }

            // extract token type and token
            const [token_type, access_token] = auth_header.trim().split(/[ ]+/);

            // check if token type is bearer token
            if (token_type !== 'Bearer') {
                // throw error
                throw new CustomError({
                    message: "Invalid token type", 
                    status_code: 400, 
                    error_code: 1005, 
                    details: {}
                });
            }

            // check if token is defined
            if (!access_token) {
                // throw error
                throw new CustomError({
                    message: "Invalid token", 
                    status_code: 400, 
                    error_code: 1005, 
                    details: {}
                });
            }

            // validate access token
            jwt.verify(
                access_token, 
                gConfig.JWT_ENCRYPT_SECRET, 
                {
                    algorithms: ['HS256'],
                    issuer: gConfig.JWT_ISSUER,
                    audience: gConfig.JWT_AUDIENCE
                }, 
                (err, decoded) => {
                    if (err) {
                        // check if token has expired error
                        if (err.name == 'TokenExpiredError') {
                            // return error
                            res.status(400);
                            res.json({
                                success: false,
                                error: {
                                    code: 1007,
                                    message: "Token has expired",
                                    details: {}
                                }
                            });

                            return;
                        }

                        // return error
                        res.status(400);
                        res.json({
                            success: false,
                            error: {
                                code: 1005,
                                message: "Invalid token",
                                details: {}
                            }
                        });

                        return;
                    }

                    // attach token body to request user object
                    req.access_token = decoded;

                    // move to next middleware
                    next();
                }
            );

        } catch (error) {
            // pass the error to next middleware
            next(error);
        }
    }
}

// export object
module.exports = VerifyAccessToken;