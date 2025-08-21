const MySQL = require('../database/rdbms/mysql')

/**
 * This library authorize client requested scope(s)..
 * 
 * Author: Attamah Celestine .C.
 * Email: attamahcelestine@gmail.com
 * Date: 17/04/2023
 */

/**
 * Authorize scope for user or client.
 * 
 * @param {string} scope Scope to authorize.
 * @param {string} role Role name of user or client.
 * 
 * Note: If the scope value is "default", the default scope for the role will be issued.
 * 
 * @returns Array of authorized scopes.
 * 
 */
const authorizeScope = async function(scope, role) {
    const scopes = scope.trim().split(/[ ]+/);
    const role_policies = {};
    const scope_filter = [];
    const default_scopes = [];

    // scope with default value can not contain other scopes
    if (scopes.includes('default') && scopes.length > 1) {
        return [];
    }

    // get role ID
    let results = await MySQL.query(
        'SELECT id FROM roles WHERE name = ? LIMIT 1',
        [role]
    );

    // fetch all the scopes for the role
    results = await MySQL.query(
        `SELECT 
            B.name AS resource,
            A.action,
            A.attributes 
        FROM access_permissions AS A LEFT JOIN access_resources AS B ON A.resource_id = B.id 
        WHERE A.role_id = ?`,
        [results[0].id]
    );

    // check if role has no permission
    if (results.length == 0) {
        return [];
    }

    // create role policies
    for (let result of results) {
        // check if resource exists
        if (role_policies[result.resource] == undefined) {
            role_policies[result.resource] = {};
        }

        // check if action exists
        if (role_policies[result.resource][result.action] == undefined) {
            role_policies[result.resource][result.action] = [];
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
            if (role_policies[result.resource][result.action].includes(attribute)) {
                continue;
            }

            // add attribute to action
            role_policies[result.resource][result.action].push(attribute);
        }
    }

    // iterate through the personal policies
    for (let resource in role_policies) {
        // retrieve resource policies
        const resource_policies = gAccessControl.getResourcePolicies(resource)['action'];

        // check if client or user can perform all the action on the resource
        if (JSON.stringify(resource_policies) == JSON.stringify(role_policies[resource])) {
            // add resource to default scopes
            default_scopes.push(resource);

            // add resource to scope filter
            scope_filter.push(resource);

        } else {
            // iterate through the actions
            for (let action in role_policies[resource]) {
                // check if attribute is empty
                if (role_policies[resource][action].length == 0) {
                    // add action to default scopes
                    default_scopes.push(`${resource}:${action}`);

                    // continue to next action
                    continue;
                }

                // check if client or user can perform action on all the attribute
                if (JSON.stringify(resource_policies[action]) == JSON.stringify(role_policies[resource][action])) {
                    // add action to default scopes
                    default_scopes.push(`${resource}:${action}`);

                    // add action to scope filter
                    scope_filter.push(`${resource}:${action}`);

                    // continue to next action
                    continue;
                }

                // iterate through the attributes
                for (let attribute of role_policies[resource][action]) {
                    // add attribute to default scopes
                    default_scopes.push(`${resource}:${action}:${attribute}`);
                }
            }
        }

        // iterate through the actions
        for (let action in role_policies[resource]) {
            // check if attribute is empty
            if (role_policies[resource][action].length == 0) {
                // add action to scope filter
                scope_filter.push(`${resource}:${action}`);

                // continue to next action
                continue;
            }

            // iterate through the attributes
            for (let attribute of role_policies[resource][action]) {
                // add attribute to scope filter
                scope_filter.push(`${resource}:${action}:${attribute}`);
            }
        }
    }

    // check if scope is default
    if (scopes.includes('default')) {
        // return all the default scopes
        return default_scopes;
    }

    // filter out all the invalid scopes
    return scopes.filter(scope => scope_filter.includes(scope));
}

// export module
module.exports = authorizeScope;