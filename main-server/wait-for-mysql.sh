#!/bin/bash
until mysqladmin ping -h mysql -u "${DB_USERNAME}" -p"${DB_PASSWORD}" --silent; do
    echo "Waiting for MySQL to be ready..."
    sleep 5
done
echo "MySQL is ready, starting application..."
exec "$@"