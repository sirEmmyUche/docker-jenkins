/**
 * The middleware hangle "me" ID pass into the API endpoint by retrieving the user's ID 
 * from OAuth access token and updating the "me" to real user's ID.
 * 
 * 
 * Author: Attamah Celestine .C.
 * Email: attamahcelestine@gmail.com
 * Date: 23/08/2023
 */

/**
 * Convert pass `me` ID to real user's ID.
 *
 * @param {string} parameter Parameter for the ID.
 * 
 */
const handleMeId = function(parameter) {
    return (req, res, next) => {
        try {
            if (req.params[parameter] == 'me') {
                req.params[parameter] = req.access_token.account_id;
            }

            // move to next middleware
            next();

        } catch (error) {
           // pass the error to next middleware
           next(error);
       }
    }
}

// export functions
module.exports = handleMeId;