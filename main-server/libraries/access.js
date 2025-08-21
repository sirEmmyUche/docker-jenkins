/**
 * This library implement role and attribute based access control (RABAC) which 
 * is a combination of RBAC and ABAC
 * 
 * Author: Attamah Celestine .C.
 * Email: attamahcelestine@gmail.com
 * Date: 17/04/2023
 */

class AccessControl {
    constructor(policies = {}) {
        this.policies = policies;
    }

    /**
     * Check if scope has permission to perform an action on a resource.
     * 
     * @param {string} scope Scope to check permission. Scope can be in these formats: 
     * "resource:action:attribute", "resource:action", "resource:attribute", "resource".
     * 
     * @returns {array} Array of boolean, resource, action, and attribute.
     */
    can(scope) {
        // split scope into array
        scope = scope.split(':');

        let resource, action, attribute;
        let valid = false;

        // check if resource does not exist
        if (!this.policies[scope[0]]) {
            // return result
            return [valid, resource, action, attribute];
        }

        // check if scope contain resource, action, and attribute
        if (scope.length == 3) {
            resource = scope[0];
            action = scope[1];
            attribute = scope[2];

            // check if scope is valid
            if (this.policies[resource]['action'][action].includes(attribute)) {
                valid = true;
            }
        }

        // check if scope contain only resource and action or attribute
        if (scope.length == 2) {
            resource = scope[0];
            
            // check if next value is action
            if (this.policies[resource]['action'][scope[1]]) {
                action = scope[1];
                attribute = '*';
                valid = true;

            } else {
                // check if any action has the attribute
                for (let action in this.policies[resource]['action']) {
                    // check if any action has attribute equal to scope[1]
                    if (this.policies[resource]['action'][action].includes(scope[1])) {
                        // set action and attribute
                        action ='*';
                        attribute = scope[1];
                        valid = true;
                        break;
                    }
                }
            }
        }

        // check if scope contain only resource
        if (scope.length == 1) {
            resource = scope[0];
            action = '*';
            attribute = '*';
            valid = true;
        }

        // return result
        return [valid, resource, action, attribute];
    }

    /**
     * Get resource policies.
     * 
     * @param {string} resource Name of the resource.
     * 
     * @returns {object} Object of policies.
    */
    getResourcePolicies(resource) {
        return this.policies[resource];
    }
}

// export class
module.exports = AccessControl;