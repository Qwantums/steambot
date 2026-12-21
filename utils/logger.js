const fs = require('fs');
const path = require('path');

const logPath = path.join(__dirname, '../error.log');

function logError(error, context = '') {
    const timestamp = new Date().toISOString();
    const message = `[${timestamp}] ${context}\n${error?.stack || error}\n\n`;
    fs.appendFileSync(logPath, message);
}

module.exports = { logError };