const MySQL = require('../database/rdbms/mysql')

class DBModel{
    /**
     * Check if Interest ID exists.
     * 
     * @param {string} interest_id Interest ID.
     * @returns {boolean} True if exists, false otherwise.
     */
    static async interestExists(interest_id) {
        try {
            const results = await MySQL.query(
                'SELECT 1 FROM interests WHERE id = ? LIMIT 1',
                [interest_id]
            );

            if (results.length < 1) {
                return false; // Interest does not exist
            }

            return true; // Interest exists
        } catch (error) {
            throw error; // Handle error appropriately
        }
    }
}

module.exports = DBModel;