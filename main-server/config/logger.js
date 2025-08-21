/*
 * Using winston to log and display errors on console
 * when necessary. Some errors is logged to a file(s) in logs folder
 * 
 * Author: Uche Osuchukwu
 * Date: 07/04/2025
 * 
 */

const winston = require('winston');

// create a logger
const logger = winston.createLogger({
    level: 'error',
    format: winston.format.json(),
    defaultMeta: {service: 'user-service'},
    transports: [
        new winston.transports.File({filename: 'logs/error.log', level: 'error'}),
    ]
});

// log to console if not in production
if (process.env.NODE_ENV !== 'production') {
    logger.add(new winston.transports.Console({
        format: winston.format.simple()
    }));
}

// add to global variables
global.gLogger = logger;