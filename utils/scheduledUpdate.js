const cron = require('node-cron');
const db = require('../database.js');
const { refreshUser } = require('./steamRefresh.js');

function startScheduler() {
    // Sunday + Wednesday at 3:00 AM
    cron.schedule('0 3 * * 0,3', async () => {
        console.log('Starting scheduled Steam refresh...');
        const users = db.prepare('SELECT discord_id, steam_id FROM users').all();

        for (const user of users) {
            try {
                await refreshUser(user);
                await new Promise(r => setTimeout(r, 1500));
            } catch (err) {
                console.error(`Failed to refresh ${user.discord_id}:`, err.message);
            }
        }
        console.log('Scheduled refresh finished.');
    });
}

module.exports = { startScheduler };