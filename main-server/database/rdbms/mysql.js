/*
 * This is an abstraction layer for mysql
 *
 * Note: config.js have to be loaded first, otherwise it will not 
 * find the settings to initialise
 * 
 * Author:Uche Osuchukwu
 * Email: osuchukwuuche@gmail.com
 * Date: 7/4/2025
 * 
 */

const mysql = require('mysql2');

// Create MySQL connection pool with promises
const pool = mysql.createPool({
    connectionLimit: 10,
    host: process.env.DB_HOST,
    database: process.env.DB_DATABASE,
    user: process.env.DB_USERNAME,
    password: process.env.DB_PASSWORD,
    charset: 'utf8mb4',
    supportBigNumbers: true,
    connectTimeout: 10000,
}).promise(); // <-- use promise wrapper

let retryCount = 0;
const maxRetries = 10;
const initialRetryDelay = 10000;
const maxRetryDelay = 60000; 

// Pool error handling
pool.on('error', async (err) => {
    console.error('Database pool error...:', err);
    switch (err.code) {
        case 'PROTOCOL_CONNECTION_LOST':
        case 'ECONNREFUSED':
        case 'ETIMEDOUT':
        case 'ENOTFOUND': // Handle hostname resolution errors
            await attemptReconnect();
            break;
        case 'ER_ACCESS_DENIED_ERROR':
            console.error('Database credentials invalid. Exiting...');
            process.exit(1);
        default:
            console.error('Unhandled database error. Consider alerting devs.');
    }
});

// Reconnection logic
async function attemptReconnect() {
    if (retryCount >= maxRetries) {
        console.error('Maximum reconnect attempts reached. Exiting...');
        process.exit(1);
    }
    const retryDelay = Math.min(initialRetryDelay * Math.pow(2, retryCount), maxRetryDelay);
    console.error(`Retrying database connection in ${retryDelay / 1000}s... (Attempt ${retryCount + 1}/${maxRetries})`);
    retryCount++;
    await new Promise((resolve) => setTimeout(resolve, retryDelay));

    try {
        const conn = await pool.getConnection();
        console.log('Successfully reconnected to database');
        conn.release();
        retryCount = 0; // Reset counter
    } catch (err) {
        console.error('Reconnect failed:', err);
        await attemptReconnect(); // recursive retry
    }
}

// Health check every 5 mins
setInterval(async () => {
    try {
        const conn = await pool.getConnection();
        console.log('MySql database is healthy');
        conn.release();
    } catch (err) {
        console.error('MySql database health check failed:', err);
        await attemptReconnect(); // Optional: auto-reconnect if health fails
    }
}, 300000);

// Retry helper
async function withRetries(fn, retries = 3) {
    while (retries > 0) {
        try {
            return await fn();
        } catch (err) {
            retries--;
            console.error(`Operation failed. Retrying (${3 - retries}/3)...`, err);
            if (retries === 0) throw err;
        }
    }
}

// MySQL class
class MySQL {
    static async query(sql, values) {
        return withRetries(async () => {
            const [results] = values ? await pool.query(sql, values) : await pool.query(sql);
            return results;
        });
    }

    static async transaction(...callbacks) {
        return withRetries(async () => {
            const conn = await pool.getConnection();
            try {
                await conn.beginTransaction();
                let previousResults;
                for (const cb of callbacks) {
                    const { query, values } = cb(previousResults);
                    const [results] = values ? await conn.query(query, values) : await conn.query(query);
                    previousResults = results;
                }
                await conn.commit();
                return previousResults;
            } catch (err) {
                await conn.rollback();
                throw err;
            } finally {
                conn.release();
            }
        });
    }
}

module.exports = MySQL;

// const mysql = require('mysql2');

// // initialise mysql connection
// const pool = mysql.createPool({
//     connectionLimit: gConfig.db.mysql.connection_limit,
//     host: `${process.env.DB_HOST}`,
//     database: `${process.env.DB_DATABASE}`,
//     user: `${process.env.DB_USERNAME}`,
//     password: `${process.env.DB_PASSWORD}`,
//     charset: 'utf8mb4',
//     supportBigNumbers: true
// });

// // Class that contains MySQL's query helper function
// class MySQL {
//     static query(sql, ...args) {
//         return new Promise((resolve, reject) => {
//             // get connection from pool
//             pool.getConnection((err, conn) => {
//                 if (err) return reject(err); // not connected
//                 console.log('Connected to mySQL database')
//                 if (args.length > 0) { // bind values to sql
//                     conn.query(sql, args[0], (err, results) => {
//                         // when done with the connection, release it.
//                         conn.release();

//                         // handle error after the release.
//                         if (err) return reject(err);

//                         // result
//                         return resolve(results);
//                     });

//                 } else { // no binding
//                     conn.query(sql, (err, results) => {
//                         // when done with the connection, release it.
//                         conn.release();

//                         // handle error after the release.
//                         if (err) return reject(err);

//                         // result
//                         return resolve(results);
//                     });
//                 }
//             });
//         });
//     }

//     static transaction(...callbacks) {
//         return new Promise((resolve, reject) => {
//             // get connection from pool
//             pool.getConnection((err, conn) => {
//                 if (err) return reject(err); // not connected

//                 // start transaction
//                 conn.beginTransaction(err => {
//                     if (err) {
//                         return conn.rollback(() => {
//                             reject(err);
//                         });
//                     }

//                     let data;

//                     function executeQueries(counter, previous_results) {
//                         data = callbacks[counter](previous_results); // call each function

//                         if (typeof data.values == 'undefined') { // no pass in values
//                             // execute query
//                             conn.query(data.query, (err, results) => {
//                                 if (err) {
//                                     return conn.rollback(() => {
//                                         reject(err);
//                                     });
//                                 }

//                                 // check if is the last query
//                                 if (counter == (callbacks.length - 1)) {
//                                     conn.commit(err => {
//                                         if (err) {
//                                             conn.rollback(() => {
//                                                 reject(err);
//                                             });
//                                         }

//                                         // when done with the connection, release it.
//                                         conn.release();
        
//                                         resolve();
//                                     });

//                                 } else {
//                                     executeQueries(counter + 1, results);
//                                 }
//                             });

//                         } else {
//                             // execute query
//                             conn.query(data.query, data.values, (err, results) => {
//                                 if (err) {
//                                     return conn.rollback(() => {
//                                         reject(err);
//                                     });
//                                 }

//                                 // check if is the last query
//                                 if (counter == (callbacks.length - 1)) {
//                                     conn.commit(err => {
//                                         if (err) {
//                                             conn.rollback(() => {
//                                                 reject(err);
//                                             });
//                                         }

//                                         // when done with the connection, release it.
//                                         conn.release();
        
//                                         resolve();
//                                     });

//                                 } else {
//                                     executeQueries(counter + 1, results);
//                                 }
//                             });
//                         }
//                     }

//                     // start the execution
//                     executeQueries(0, null);
//                 });
//             });
//         });
//     }
// }

// // add to global variables
// module.exports = MySQL;
