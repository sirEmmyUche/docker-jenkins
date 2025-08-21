const { Kafka } = require('kafkajs');
const EventEmitter = require('events');

const kafka = new Kafka({
    clientId: 'groovvee-local-kafka',
    brokers: ['kafka:9092'], 
    connectionTimeout: 30000,
    retry: { retries: 10, initialRetryTime: 300 },
    metadataMaxAge: 10000,
});

const consumer = kafka.consumer({ groupId: 'audio-transcode-group'});

class KafkaEventEmitter extends EventEmitter {}
const kafkaEmitter = new KafkaEventEmitter();

let audioQueue = []; // Store incoming video messages here

(async () => {
    try {
        console.log('Connecting to Kafka...');
        await consumer.connect();
        // console.log('Connected to Kafka successfully.');

        // console.log('Subscribing to topic: video-transcoding...');
        await consumer.subscribe({ topic: 'audio-transcoding', fromBeginning: false });
        // console.log('Subscribed to topic successfully.');

        await consumer.run({
            eachMessage: async ({ message }) => {
                console.log(`Received audio data: ${message.value.toString()}`);
                const audioData = JSON.parse(message.value);

                console.log('audioData:',audioData)
                
                // Store the video data in a queue or database
                audioQueue.push(audioData.messageData);
                
                // Emit an event to signal that new data is available
                kafkaEmitter.emit('newAudioData', audioData);
            }
        });

    } catch (error) {
        console.error('Error setting up Kafka consumer:', error);
    }
})();

module.exports = { kafka, consumer, kafkaEmitter, audioQueue };

