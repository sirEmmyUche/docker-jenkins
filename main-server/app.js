/**
 * This is the main entry point of the application.
 * 
 * Server configuration is in a folder "config".
 * 
 * Author: Uche Osuchukwu
 * Email: osuchukwuuche@gmail.com
 * Date: 07/04/2025
 * 
 */

require('dotenv').config(); // import environment variables
require('./config/config'); // load configuration
require('./config/logger'); // add logger to global
// require('./database/nosql/redis'); // load REDIS database
require('./database/nosql/opensearch'); // load OpenSearch database
require('./database/rdbms/mysql'); // load MySQL database
require('./config/access_control'); // load and initialize access control
const http = require('http');
const express = require('express');
const api_route_v1 = require('./api/v1/index.js');
const cors = require('cors');
const app = express();
const WebSocketService = require('./services/websocket_service');

// set a base directory
global.__basedir = __dirname;

// when behind a proxy/load balancer
app.set('trust proxy', 1);

// this is needed for AWS Application Load Balancer (ALB) health check
app.get('/health', (req, res) => {
    res.status(200);
    res.send('OK');
});

// Development-only CORS configuration --u
app.use(cors({
    origin: '*',
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization','Access-Control-Allow-Origin'],
    credentials: true
}));

// route for API version 1
app.use('/v1', api_route_v1);

//Remove this when testing is done. Do not use this for production
// app.use("/public", express.static('public'));

// start listening on provided port
const server = http.createServer(app);
const wsService = WebSocketService.initialize(server);
const PORT = 8080

server.listen(PORT,'0.0.0.0', () => { // the 0.0.0.0 is needed for docker port network to function properly
    // console.log('it is working...')
    console.log(`Server is listening on port ${PORT}`);
    gLogger.log('info', `Server is listen on port ${PORT}`);
});

