#!/bin/bash
echo 'run after_install.sh: ' >> /home/ubuntu/groovvee-api-server/deploy.log

# Add the npm path to PATH
export PATH=/home/ubuntu/.nvm/versions/node/v18.16.0/bin:$PATH

echo 'cd /home/ubuntu/groovvee-api-server' >> /home/ubuntu/groovvee-api-server/deploy.log
cd /home/ubuntu/groovvee-api-server >> /home/ubuntu/groovvee-api-server/deploy.log

echo 'npm install' >> /home/ubuntu/groovvee-api-server/deploy.log 
npm install >> /home/ubuntu/groovvee-api-server/deploy.log
sudo chown -R ubuntu:ubuntu /home/ubuntu/groovvee-api-server/*
sudo chmod -R 755 /home/ubuntu/groovvee-api-server
