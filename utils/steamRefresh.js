const db = require('../database.js');

async function refreshUser(user) {
    const apiKey = process.env.STEAM_API_KEY;
    if (!apiKey) throw new Error('No Steam API key');

    const { discord_id, steam_id } = user;

    const gamesRes = await fetch(
        `https://api.steampowered.com/IPlayerService/GetOwnedGames/v0001/?key=${apiKey}&steamid=${steam_id}&format=json&include_played_free_games=1&include_appinfo=1`
    );
    const gamesData = await gamesRes.json();

    if (!gamesData.response || gamesData.response.game_count === undefined) {
        throw new Error('Private or invalid profile');
    }

    const games = gamesData.response.games || [];
    const totalMinutes = games.reduce((sum, g) => sum + (g.playtime_forever || 0), 0);
    const totalHours = Math.round(totalMinutes / 60);

    // update total hours
    db.prepare(`
        UPDATE users SET total_hours = ?, last_updated = ? WHERE discord_id = ?
    `).run(totalHours, Date.now(), discord_id);

    // upsert games
    const upsert = db.prepare(`
        INSERT INTO user_games (discord_id, app_id, name, playtime_minutes)
        VALUES (?, ?, ?, ?)
        ON CONFLICT(discord_id, app_id) DO UPDATE SET
            name = excluded.name,
            playtime_minutes = excluded.playtime_minutes
    `);

    const upsertMany = db.transaction((games) => {
        for (const game of games) {
            const minutes = game.playtime_forever || 0;
            if (minutes === 0) continue;
            upsert.run(discord_id, game.appid, game.name || 'Unknown', minutes);
        }
    });
    upsertMany(games);

    // remove games that are no longer returned
    const currentAppIds = new Set(games.map(g => g.appid));
    const existing = db.prepare('SELECT app_id FROM user_games WHERE discord_id = ?').all(discord_id);
    const toRemove = existing.filter(r => !currentAppIds.has(r.app_id)).map(r => r.app_id);

    if (toRemove.length > 0) {
        const remove = db.prepare('DELETE FROM user_games WHERE discord_id = ? AND app_id = ?');
        const removeMany = db.transaction((ids) => {
            for (const id of ids) remove.run(discord_id, id);
        });
        removeMany(toRemove);
    }
}

module.exports = { refreshUser };