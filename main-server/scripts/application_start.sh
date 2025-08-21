#!/bin/bash
export NVM_DIR="$HOME/.nvm"

# Ensure nvm is available
if [ -s "$NVM_DIR/nvm.sh" ]; then
  . "$NVM_DIR/nvm.sh"
else
  echo "nvm not found" >> /home/ubuntu/groovvee-api-server/deploy.log
  exit 1
fi

# Use the correct Node version
nvm use v18.16.0

# Update the PATH to include nvm's node binary
export PATH="/home/ubuntu/.nvm/versions/node/v18.16.0/bin:$PATH"

# Log the versions for debugging
echo "Node version: $(which node)" >> /home/ubuntu/groovvee-api-server/deploy.log
echo "PM2 version: $(which pm2)" >> /home/ubuntu/groovvee-api-server/deploy.log

# Ensure PM2 is available and restart the application
echo 'run application_start.sh: ' >> /home/ubuntu/groovvee-api-server/deploy.log
echo 'sudo -u ubuntu /home/ubuntu/.nvm/versions/node/v18.16.0/bin/pm2 restart groovvee-api-server' >> /home/ubuntu/groovvee-api-server/deploy.log
sudo -u ubuntu /home/ubuntu/.nvm/versions/node/v18.16.0/bin/pm2 restart groovvee-api-server >> /home/ubuntu/groovvee-api-server/deploy.log
