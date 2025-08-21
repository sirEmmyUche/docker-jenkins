/**
 * Access Control for Groovvee API server using access.js library.
 * 
 * Note: Policies have to be loaded from database.
 * 
 * Author: Uche Osuchukwu.
 * Date: 7/04/2025
 * 
 */

const AccessControl = require('../libraries/access');
const MySQL = require('../database/rdbms/mysql')

// policies data structure used by access.js
/*const policies = {
    'account': {
        'action': {
            'create': [],
            'verification': [],
            'update': ['phone_number', 'billing_address']
        },
        'possession': {
            'client': {
                'create': 'any'
            },
            'user': {
                'verification': 'own',
                'update': 'own'
            }
        }
    },
    'video': {
        'action': {
            'read': ['subtitle', 'views'],
            'write': ['subtitle']
        },
        'possession': {
            'user': {
                'read': 'any',
                'write': 'own'
            }
        }
    }
}*/

// load access policies from database
async function loadAccessPolicies() {
    const policies = {};

    // fetch access policies from database
    const results = await MySQL.query(
        `SELECT 
            C.name AS role,
            B.name AS resource,
            A.action,
            A.possession,
            A.attributes 
        FROM access_permissions AS A LEFT JOIN access_resources AS B ON A.resource_id = B.id 
        LEFT JOIN roles AS C ON A.role_id = C.id WHERE C.enabled = 1`
    );

    // check if results is empty
    if (results.length == 0) {
        throw new Error('No access policies found in database');
    }

    // create policies object
    for (let result of results) {
        // check if resource exists
        if (policies[result.resource] == undefined) {
            policies[result.resource] = {
                'action': {},
                'possession': {}
            };
        }

        // check if action exists
        if (policies[result.resource]['action'][result.action] == undefined) {
            policies[result.resource]['action'][result.action] = [];
        }

        // check if role already exist
        if (policies[result.resource]['possession'][result.role] == undefined) {
            policies[result.resource]['possession'][result.role] = {};

            // add the possession
            policies[result.resource]['possession'][result.role][result.action] = result.possession;
        }

        // check if action already exist inside role
        if (policies[result.resource]['possession'][result.role][result.action] == undefined) {
            // add the possession
            policies[result.resource]['possession'][result.role][result.action] = result.possession;
        }

        // check if attribute exists
        if (result.attributes == null) {
            continue;
        }

        // attributes
        const attributes = result.attributes.split(/[ ]+/);

        // iterate through the attributes
        for (let attribute of attributes) {
            // check if attribute has been added to the action
            if (policies[result.resource]['action'][result.action].includes(attribute)) {
                continue;
            }

            // add attribute to action
            policies[result.resource]['action'][result.action].push(attribute);
        }
    }

    // initiate access control and add to global variables
    global.gAccessControl = new AccessControl(policies);
}

try {
    loadAccessPolicies();

} catch (error) {
    // log the error to log file
    gLogger.log('error', error.message, {stack: error.stack});
}