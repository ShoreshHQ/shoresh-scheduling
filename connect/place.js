/**
 * The place the connector works in: the one spot it is chosen, and opened. A place says where()
 * (the camp), answers ask({ api, method, fields }) with a kind, and has its own words
 * (place-salesforce.js says each).
 */
const place = require("./place-salesforce");

/**
 * The place opened with this computer's settings (its signInSettings of env), for the AI
 * connection, the command line, code mode and the connection test alike.
 */
function open({ env = process.env, ...options } = {}) {
  return place.open({ ...place.signInSettings(env), ...options });
}

module.exports = { ...place, open };
