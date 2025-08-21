const { Kafka } = require('kafkajs');

const kafka = new Kafka({
    clientId: 'groovvee-local-kafka',
    brokers: ['kafka:9092'] 
});

const producer = kafka.producer({
    retry: {
        retries: 10,  // Retry up to 10 times
        initialRetryTime: 300,  // Start with a 300ms delay
    }
});

const consumer = kafka.consumer({ groupId: 'transcoding-group' });
const audioConsumer = kafka.consumer({ groupId: 'audio-transcode-group' });

module.exports = { kafka, producer, consumer, audioConsumer  };
