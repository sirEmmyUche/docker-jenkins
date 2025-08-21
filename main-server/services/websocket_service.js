require('dotenv').config();
const socketIo = require('socket.io');
const jwt = require('jsonwebtoken');
const account_model = require("../models/account")
class WebSocketService {
    constructor(server) {
        this.io = socketIo(server, {
            path: '/v1/ws',
            cors: {
                origin: 'http://localhost:5173',
                // origin: ['http://127.0.0.1:5500'],
                methods: ['GET', 'POST'],
                allowedHeaders: ['Authorization', 'Content-Type','Access-Control-Allow-Origin'],
                credentials: true
            }
        });

        // Authentication middleware
        this.io.use(async (socket, next) => {
            try {

                const isToken = socket.handshake.auth.token;
                // console.log("Incoming token:", token);
                if (!isToken) {
                    return next(new Error('Authentication error'));
                }
                //split the token into two part
                const [bearer, token] = isToken.split(" ")

                if(bearer !== 'Bearer' || !token){
                    return next(new Error('Invalid token type.'));
                }
                
                const decoded = jwt.verify(token, gConfig.JWT_ENCRYPT_SECRET);
                socket.user = decoded;
                next();

                //previous
                // const token = socket.handshake.auth.token;
                // // console.log("Incoming token:", token);
                // if (!token) {
                //     return next(new Error('Authentication error'));
                // }
                // // check for token type

                // // console.log("JWT Secret:", gConfig.JWT_ENCRYPT_SECRET);
                // const decoded = jwt.verify(token, gConfig.JWT_ENCRYPT_SECRET);
                // socket.user = decoded;
                // next();
            } catch (error) {
                console.log("Error authenticating...",error)
                next(new Error('Authentication error'));
            }
        });

        this.io.on('connect', this.handleConnection.bind(this));
    }

    handleConnection(socket) {
        console.log(`Client connected: ${socket.id}`);

        socket.on('join-stream', async (streamId) => {
            // Check if user is banned
            const isBanned = await gRedisClient.sismember(
                `live-stream-chat-banned:${streamId}`,
                socket.user.account_id
            );
            
            if (isBanned) {
                socket.emit('error', { message: 'You are banned from this chat' });
                return;
            }

            socket.join(`stream:${streamId}`);
            console.log(`User ${socket.user.account_id} joined stream: ${streamId}`);
            
            // Add user to active viewers
            await gRedisClient.sadd(
                `live-stream-viewers:${streamId}`,
                socket.user.account_id
            );
        });

        // Add listener for chat-message event
        socket.on('chat-message', async (message) => {
            console.log(`Received message from ${Object.keys(socket.user)}:`, message);
            // Broadcast the message to other clients in the same stream
            const user = await account_model.getAccountById(socket.user.account_id,["username"]);
            console.log("User Fetched",user);
            this.broadcastMessage(message.streamId, {message,user});
        });

        socket.on('leave-stream', async (streamId) => {
            socket.leave(`stream:${streamId}`);
            console.log(`User ${socket.user.account_id} left stream: ${streamId}`);
            
            // Remove user from active viewers
            await gRedisClient.srem(
                `live-stream-viewers:${streamId}`,
                socket.user.account_id
            );
        });

        socket.on('disconnect', () => {
            console.log(`Client disconnected: ${socket.id}`);
        });
    }

    // Method to broadcast chat messages
    broadcastMessage(streamId, message) {
        this.io.to(`stream:${streamId}`).emit('chat-message', message);
    }
}

// Create singleton instance
let instance = null;

module.exports = {
    initialize: (server) => {
        instance = new WebSocketService(server);
        console.log("Initialized web socket server with details")
        return instance;
    },
    getInstance: () => instance
}; 