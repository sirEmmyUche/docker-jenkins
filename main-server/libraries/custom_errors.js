/**
 * Custom errors here
 */

class CustomError extends Error { // parent error
    constructor(data) {
        super();
        this.name = this.constructor.name // good practice
        this.message = data.message; // error message
        this.error_code = data.error_code; // error code for debugging
        this.status_code = data.status_code; // http status code
        this.details = data.details ? data.details : {}; // optional
        this.log_error = data.log_error ? data.log_error : false; // optional
    }
}
  
module.exports = {
    CustomError
}