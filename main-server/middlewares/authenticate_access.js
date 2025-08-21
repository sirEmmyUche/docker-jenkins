/**
 * The middleware authorize a client to access a particular endpoint base 
 * on defined access control.
 * 
 * "config/access_control.js" is where the access control policies is load.
 * 
 * 
 * Author: Attamah Celestine .C.
 * Email: attamahcelestine@gmail.com
 * Date: 14/04/2023
 */

// import libraries here

/**
 * Grant user or client access base on defined access control.
 *
 * @param {string} resource Resouce access is granted for.
 * @param {string} action CRUD action or custom defined action that apply to the resouce.
 * 
 */
const authenticate = function(resource, action) {
   return (req, res, next) => {
       try {
            let scopes = [];
            let scope_valid, scope_resource, scope_action, scope_attribute;
            let access_granted = false;
            let attributes = [];

            // check if the access token has scope
            if (req.access_token.scope) {
                // console.log(req.access_token.scope)
                scopes = req.access_token.scope.trim().split(/[ ]+/);
            }

            // check if request contain fields query
            if (req.query.fields) {
                attributes = req.query.fields.split(',');
            }

            // check if user or client have permission
            for (let scope of scopes) {
                // extract resource, action, and attribute from scope
                [scope_valid, scope_resource, scope_action, ] = gAccessControl.can(scope);
                // console.log(scope_valid, scope_resource,scope_action)
                // check if scope is not valid
                if (!scope_valid) {
                    // skip to next scope
                    continue;
                }

                // check if needed scope is available
                if (scope_resource == resource && (scope_action == action || scope_action == '*')) {
                    access_granted = true;
                    break; // break loop
                }
            }

            // check if scope is not granted
            if (!access_granted) {
                // return access not granted
                res.status(403);
                res.json({
                    success: false,
                    error: {
                        code: 1008,
                        message: "Not authorized", 
                        details: {}
                    }
                });

                return;
            }

            // check if the provided scopes can perform an action on attributes
            if (attributes.length > 0) {
                // iterate through scopes
                for (let scope of scopes) {
                    // extract resource, action, and attribute from scope
                    [scope_valid, scope_resource, scope_action, scope_attribute] = gAccessControl.can(scope);

                    // check if scope is not valid
                    if (!scope_valid) {
                        // skip to next scope
                        continue;
                    }

                    // check if scope is granted
                    if (scope_resource == resource && (scope_action == action || scope_action == '*')) {
                        // check if scope attribute is wildcard
                        if (scope_attribute == '*') {
                            attributes = []; // remove all attributes from attributes array
                            break; // break loop
                        }

                        // check if attribute is allowed
                        if (attributes.indexOf(scope_attribute) > -1) {
                            // remove attribute from attributes array
                            attributes.splice(attributes.indexOf(scope_attribute), 1);
                        }
                    }
                }

                // check if attributes array is not empty
                if (attributes.length > 0) {
                    // return access not granted
                    res.status(403);
                    res.json({
                        success: false,
                        error: {
                            code: 1008,
                            message: "Not authorized", 
                            details: {}
                        }
                    });

                    return;
                }
            }

            const resource_policies = gAccessControl.getResourcePolicies(resource);

            // client or user can only access their resources if the possession is "own"
            if (resource_policies['possession'][req.access_token.role][action] == 'own') {
                // set client possession
                req.access_token.possession = 'own';

            } else {
                // set client possession
                req.access_token.possession = 'any';
            }

            next(); // move to next

       } catch (error) {
           // pass the error to next middleware
           next(error);
       }
   }
}

// export functions
module.exports = authenticate;