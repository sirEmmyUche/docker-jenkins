/**
 * Client model for database operations.
 */

// import libraries and modules here
const MySQL = require('../database/rdbms/mysql')

class DBModel {
    
    /**
     * Get registered client information by client_id.
     * 
     * @param {string} client_id
     * @returns {object|null}
    */
    static async getRegisteredClient(client_id) {
        try {
            const results = await MySQL.query(
                'SELECT * FROM registered_clients WHERE client_id = ? LIMIT 1',
                [client_id]
            );

            if (results.length < 1) {
                return null;
            }

            return results[0];
            
        } catch (error) {
            throw error;
        }
    }
}

// export the module
module.exports = DBModel;