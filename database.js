const Database = require('better-sqlite3');
const db = new Database('steam.db');

db.exec(`
    CREATE TABLE IF NOT EXISTS users (
        discord_id TEXT PRIMARY KEY,
        steam_id TEXT UNIQUE,
        steam_name TEXT,
        total_hours REAL DEFAULT 0,
        last_updated INTEGER
    );

    CREATE TABLE IF NOT EXISTS user_games (
        discord_id TEXT,
        app_id INTEGER,
        name TEXT,
        playtime_minutes INTEGER DEFAULT 0,
        PRIMARY KEY (discord_id, app_id)
    );

    CREATE TABLE IF NOT EXISTS hidden_games (
        discord_id TEXT,
        app_id INTEGER,
        PRIMARY KEY (discord_id, app_id)
    );
`);

module.exports = db;