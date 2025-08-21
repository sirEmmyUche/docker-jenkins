/*
 * This add Redis client to Node.js global
 * 
 * Note: config.js have to be loaded first, otherwise it will not 
 * find the settings to initialise
 * 
 * Author: Uche Osuchukwu .C.
 * Email: osuchukwuuche@gmail.com
 * Date: 06/8/2023
 * 
 */

console.log('Current NODE_ENV:', process.env.NODE_ENV);

//const isDevelopment = process.env.NODE_ENV === 'development';

const isDevelopment = true

const EventEmitter = require('events');

// For development, create a mock client with the commands we need
const createMockClient = () => {
    const storage = new Map();
    const setStorage = new Map();
    const scripts = new Map();
    const zsetStorage = new Map();

    // Create an event emitter instance
    const eventEmitter = new EventEmitter();

    return Object.assign(eventEmitter, {
        connect: async () => Promise.resolve(),
        sendCommand: async (args) => {
            const [command, ...params] = args;
            let key, score, member, count, seconds, val;

            switch (command.toUpperCase()) {
                case 'SCRIPT':
                    const [subCommand, script] = params;
                    if (subCommand.toUpperCase() === 'LOAD') {
                        const mockSha = 'mockedScriptHash123';
                        scripts.set(mockSha, script);
                        return mockSha;
                    }
                    return null;

                case 'EVALSHA':
                    const [sha, keyCount, ...rest] = params;
                    key = rest[0];
                    const resetAfterMs = parseInt(rest[2], 10);

                    let hits = parseInt(storage.get(key) || '0', 10);
                    hits += 1;
                    storage.set(key, hits.toString());

                    let ttl = parseInt(storage.get(`${key}:ttl`) || resetAfterMs.toString(), 10);
                    storage.set(`${key}:ttl`, ttl.toString());

                    return [hits, ttl]; // Rate limiter expects [hits, ttl]

                case 'GET':
                    return storage.get(params[0]) || null;

                case 'SET':
                    key = params[0];
                    val = params[1];
                    storage.set(key, val);
                    if (options.EX) {
                        const ttlMilliseconds = options.EX * 1000;
                        storage.set(`${key}:ttl`, ttlMilliseconds);
                        storage.set(`${key}:ttlSetAt`, Date.now());
                        setTimeout(() => {
                            storage.delete(key);
                        }, ttlMilliseconds);
                    }
                    return 'OK';

                case 'INCR':
                    key = params[0];
                    const currentValue = parseInt(storage.get(key) || '0', 10);
                    const newValue = currentValue + 1;
                    storage.set(key, newValue.toString());
                    return newValue;

                case 'PTTL':
                    key = params[0];
                    const ttlValue = storage.get(`${key}:ttl`);
                    if (!ttlValue) return -2; // Key does not exist

                    const ttlSetAt = storage.get(`${key}:ttlSetAt`);
                    const elapsedTime = Date.now() - parseInt(ttlSetAt, 10);
                    const remainingTTL = parseInt(ttlValue, 10) - elapsedTime;

                    return remainingTTL > 0 ? remainingTTL : -2; // Return remaining TTL or -2 if expired

                case 'DEL':
                    count = 0;
                    for (const delKey of params) {
                        if (storage.delete(delKey)) count++;
                        if (setStorage.delete(delKey)) count++;
                        if (zsetStorage.delete(delKey)) count++;
                    }
                    return count;
                case 'TTL':
                    key = params[0];
                    ttlMilliseconds = storage.get(`${key}:ttl`);
                    if (!ttlMilliseconds) return -2; // Key does not exist

                    ttlSetAt = storage.get(`${key}:ttlSetAt`);
                    elapsedTime = Date.now() - parseInt(ttlSetAt, 10);
                    remainingTTL = Math.floor((parseInt(ttlMilliseconds, 10) - elapsedTime) / 1000);

                    return remainingTTL > 0 ? remainingTTL : -2; // Return TTL in seconds or -2 if expired

                case 'SETEX':
                    key = params[0];
                    seconds = parseInt(params[1], 10);
                    val = params[2];
                    const ttlMilliseconds = seconds * 1000;
                    storage.set(key, val);
                    storage.set(`${key}:ttl`, ttlMilliseconds);
                    storage.set(`${key}:ttlSetAt`, Date.now());
                    setTimeout(() => {
                        storage.delete(key);
                    }, ttlMilliseconds);
                    return 'OK';

                case 'SADD':
                    key = params[0];
                    const membersToAdd = params.slice(1);
                    if (!setStorage.has(key)) {
                        setStorage.set(key, new Set());
                    }
                    const setToAdd = setStorage.get(key);
                    count = 0;
                    membersToAdd.forEach(m => {
                        if (!setToAdd.has(m)) {
                            setToAdd.add(m);
                            count++;
                        }
                    });
                    return count;

                case 'SISMEMBER':
                    key = params[0];
                    member = params[1];
                    const setToCheck = setStorage.get(key);
                    return setToCheck ? (setToCheck.has(member) ? 1 : 0) : 0;

                case 'ZADD':
                    key = params[0];
                    const scoreMembers = params.slice(1);
                    if (!zsetStorage.has(key)) {
                        zsetStorage.set(key, new Map());
                    }
                    const zset = zsetStorage.get(key);
                    count = 0;

                    // Handle score-member pairs
                    for (let i = 0; i < scoreMembers.length; i += 2) {
                        score = parseFloat(scoreMembers[i]);
                        member = scoreMembers[i + 1];
                        if (!zset.has(member)) {
                            count++;
                        }
                        zset.set(member, score);
                    }
                    return count;

                // ... rest of your cases ...
            }
        },
        get: async (key) => storage.get(key) || null,
        set: async (key, value, options = {}) => {
            storage.set(key, value);
            if (options.EX) {
                setTimeout(() => {
                    storage.delete(key);
                }, options.EX * 1000);
            }
            return 'OK';
        },
        ttl: async (key) => {
            const ttlMilliseconds = storage.get(`${key}:ttl`);
            if (!ttlMilliseconds) return -2; // Key does not exist

            const ttlSetAt = storage.get(`${key}:ttlSetAt`);
            const elapsedTime = Date.now() - parseInt(ttlSetAt, 10);
            const remainingTTL = Math.floor((parseInt(ttlMilliseconds, 10) - elapsedTime) / 1000);

            return remainingTTL > 0 ? remainingTTL : -2; // Return TTL in seconds or -2 if expired
        },
        incr: async (key) => {
            const value = parseInt(storage.get(key) || '0', 10);
            const newValue = value + 1;
            storage.set(key, newValue.toString());
            return newValue;
        },
        del: async (...keys) => {
            let count = 0;
            for (const key of keys) {
                if (storage.delete(key)) count++;
                if (setStorage.delete(key)) count++;
                if (zsetStorage.delete(key)) count++;
            }
            return count;
        },
        setex: async (key, seconds, val) => {
            storage.set(key, val);
            setTimeout(() => {
                storage.delete(key);
            }, seconds * 1000);
            return 'OK';
        },
        sismember: async (key, member) => {
            const set = setStorage.get(key);
            return set ? (set.has(member) ? 1 : 0) : 0;
        },
        sadd: async (key, score, member) => {
            if (!zsetStorage.has(key)) {
                zsetStorage.set(key, new Map());
            }
            const zset = zsetStorage.get(key);
            const isNew = !zset.has(member);
            zset.set(member, parseFloat(score));
            return isNew ? 1 : 0; // Return 1 if a new member was added
        },
        zadd: async (key, score, member) => {
            if (!zsetStorage.has(key)) {
                zsetStorage.set(key, new Map());
            }
            const zset = zsetStorage.get(key);
            const isNew = !zset.has(member);
            zset.set(member, parseFloat(score));
            return isNew ? 1 : 0; // Return 1 if a new member was added
        },
        // ... rest of your methods ...
    });
};

// Choose redis implementation based on environment
const client = isDevelopment
    ? createMockClient()
    : require('redis').createClient({
        url: `redis://${gConfig.db.redis.host}:${gConfig.db.redis.port}`,
        socket: {
            connectTimeout: 10000,
            reconnectStrategy: (retries) => {
                if (retries > 10) {
                    gLogger.log('error', 'Redis max retries reached');
                    return new Error('Redis max retries reached');
                }
                return Math.min(retries * 100, 3000);
            }
        }
    });

// connection error
client.on('error', err => {
    gLogger.log('error', `Redis connection error: ${err.message}`, { stack: err.stack });
    if (isDevelopment) {
        gLogger.log('info', 'Continuing with redis-mock in development mode');
    }
});

const startConnecting = async () => {
    try {
        if (!isDevelopment) {
            await client.connect();
        }
        gLogger.log('info', `Redis ${isDevelopment ? '(mock) ' : ''}connected successfully`);
    } catch (err) {
        gLogger.log('error', `Redis connection failed: ${err.message}`, { stack: err.stack });
        if (isDevelopment) {
            gLogger.log('info', 'Continuing with redis-mock in development mode');
        }
    }
};

startConnecting();

// add to global variables
global.gRedisClient = client;