/*
 * config.json loader and initializer
 *
 * Author: Uche Osuchukwu
 * Email: osuchukwuuche@gmail.com
 * 
 */

const config = require('./config.json');
const environment_variables = config.environment;
const environment = process.env.NODE_ENV || "development";
const environment_config = config[environment];

// merge environment_variables to environment_config
Object.assign(environment_config, environment_variables);

// load and set all the settings
objectIterator(environment_config);

// iterate through object
function objectIterator(ob) {
    let keys = Object.keys(ob);
    for (let i = 0; i < keys.length; i++) {
        if (typeof ob[keys[i]] == 'object') {
            objectIterator(ob[keys[i]]);

        } else {
            assignSetting(ob, keys[i]);
        }
    }
}

// utility function that assign value to configuration variables
function assignSetting(env_config, setting) {
    // check if we need to set the value
    if (/\$env:/.test(env_config[setting])) {
        let value;
        let splits = env_config[setting].split('|');

        for (let i = 0; i < splits.length; i++) {
            if (/\$env:/.test(splits[i])) {
                value = process.env[splits[i].split(':')[1].trim()];
                if (value) {
                    env_config[setting] = value;
                    break;

                } else if (i == (splits.length - 1)) {
                    env_config[setting] = "";
                }

            } else { // must be default or defined value
                env_config[setting] = splits[i].trim();

                break;
            }
        }
    }
}

/*
 * As a best practice all global variables should be 
 * referenced via global. Syntax and their names should 
 * always begin with g.
 */
global.gConfig = environment_config;