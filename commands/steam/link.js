const { SlashCommandBuilder, MessageFlags, ActionRowBuilder, ButtonBuilder, ButtonStyle, ComponentType } = require('discord.js');
const db = require('../../database.js');
const { logError } = require('../../utils/logger.js');

// refresh cooldown tracking
const refreshCooldowns = new Map();
const REFRESH_COOLDOWN = 5 * 60 * 1000; // 5 minutes

// link attempt tracking
const linkAttempts = new Map();

function cleanupMaps() {
    const now = Date.now();

    // link attempts
    for (const [id, data] of linkAttempts) {
        if (data.lockedUntil > 0 && now > data.lockedUntil && data.count === 0) {
            linkAttempts.delete(id);
        } else if (data.lockedUntil === 0 && data.count > 0 && now > (data.lastAttempt || 0) + 24 * 60 * 60 * 1000) {
            linkAttempts.delete(id);
        }
    }

    // refresh cooldowns
    for (const [id, timestamp] of refreshCooldowns) {
        if (now - timestamp > REFRESH_COOLDOWN) {
            refreshCooldowns.delete(id);
        }
    }
}

setInterval(cleanupMaps, 30 * 60 * 1000); // every 30 minutes

module.exports = {
    data: new SlashCommandBuilder()
        .setName('steam')
        .setDescription('Steam account commands')
        .addSubcommand(sub =>
            sub
                .setName('link')
                .setDescription('Link your Steam account')
                .addStringOption(option =>
                    option
                        .setName('steamid')
                        .setDescription('SteamID64, vanity, or profile URL')
                        .setRequired(true)
                )
        )
        .addSubcommand(sub =>
            sub
                .setName('unlink')
                .setDescription('Unlink your Steam account')
        )
        .addSubcommand(sub =>
            sub
                .setName('refresh')
                .setDescription('Refresh your Steam playtime data')
        )
        .addSubcommand(sub =>
            sub
                .setName('hide')
                .setDescription('Hide a game from leaderboards')
                .addStringOption(option =>
                    option
                        .setName('game')
                        .setDescription('Game name')
                        .setRequired(true)
                        .setAutocomplete(true)
                )
        )
        .addSubcommand(sub =>
            sub
                .setName('unhide')
                .setDescription('Unhide a previously hidden game')
                .addStringOption(option =>
                    option
                        .setName('game')
                        .setDescription('Game name')
                        .setRequired(true)
                        .setAutocomplete(true)
                )
        ),

    async execute(interaction) {
        const sub = interaction.options.getSubcommand();

        // route subcommands
        if (sub === 'link') {
            await handleLink(interaction);
        } else if (sub === 'unlink') {
            await handleUnlink(interaction);
        } else if (sub === 'refresh') {
            await handleRefresh(interaction);
        } else if (sub === 'hide') {
            await handleHide(interaction);
        } else if (sub === 'unhide') {
            await handleUnhide(interaction);
        }
    },
};

async function handleLink(interaction) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    const input = interaction.options.getString('steamid').trim();
    const discordId = interaction.user.id;
    const apiKey = process.env.STEAM_API_KEY;

    if (!apiKey) {
        return interaction.editReply('Steam API key is not configured.');
    }

    // link attempt limit
    const now = Date.now();
    let data = linkAttempts.get(discordId) || { count: 0, lockedUntil: 0, lastAttempt: 0 };

    if (now < data.lockedUntil) {
        const hours = Math.ceil((data.lockedUntil - now) / 1000 / 60 / 60);
        return interaction.editReply(`Too many attempts. Try again in **${hours}** hours.`);
    }

    if (data.lockedUntil > 0 && now >= data.lockedUntil) {
        data.count = 0;
        data.lockedUntil = 0;
    }

    data.count += 1;
    data.lastAttempt = now;

    if (data.count > 3) {
        data.lockedUntil = now + 24 * 60 * 60 * 1000;
        data.count = 0;
        linkAttempts.set(discordId, data);
        return interaction.editReply('Too many attempts. You are locked for **24 hours**.');
    }

    linkAttempts.set(discordId, data);

    // already linked check
    const existing = db.prepare('SELECT steam_id FROM users WHERE discord_id = ?').get(discordId);
    if (existing) {
        return interaction.editReply(
            `You already have a Steam account linked (\`${existing.steam_id}\`).\nUnlink it first if you want to change it.`
        );
    }

    let identifier = input.trim();

    // clean url or vanity
    const urlMatch = identifier.match(/steamcommunity\.com\/(?:id|profiles)\/([a-zA-Z0-9_-]+)/i);
    if (urlMatch) {
        identifier = urlMatch[1];
    } else {
        identifier = identifier.replace(/^https?:\/\//i, '').split('/')[0];
    }

    console.log('Cleaned identifier:', identifier);

    let steamId64;

    // raw id or resolve vanity
    if (/^\d{17}$/.test(identifier)) {
        steamId64 = identifier;
    } else {
        try {
            const vanityRes = await fetch(
                `https://api.steampowered.com/ISteamUser/ResolveVanityURL/v1/?key=${apiKey}&vanityurl=${encodeURIComponent(identifier)}`
            );
            const rawText = await vanityRes.text();
            const match = rawText.match(/"steamid"\s*:\s*"(\d+)"/);
            if (!match) {
                return interaction.editReply('Could not resolve that Steam profile.');
            }
            steamId64 = match[1];
        } catch (err) {
            console.error(err);
            logError(err, `Vanity resolve failed for: ${identifier}`);
            return interaction.editReply('Failed to contact the Steam API.');
        }
    }

    // check if this Steam account is already linked to another Discord user
    const steamTaken = db.prepare('SELECT discord_id FROM users WHERE steam_id = ?').get(steamId64);
    if (steamTaken) {
        return interaction.editReply('That Steam account is already linked to another Discord user.');
    }

    try {
        // fetch owned games
        const gamesRes = await fetch(
            `https://api.steampowered.com/IPlayerService/GetOwnedGames/v0001/?key=${apiKey}&steamid=${steamId64}&format=json&include_played_free_games=1&include_appinfo=1`
        );
        const gamesData = await gamesRes.json();

        if (!gamesData.response || gamesData.response.game_count === undefined) {
            return interaction.editReply('Could not fetch games. The profile may be private.');
        }

        const games = gamesData.response.games || [];
        const totalMinutes = games.reduce((sum, g) => sum + (g.playtime_forever || 0), 0);
        const totalHours = Math.round(totalMinutes / 60);

        // get steam name
        let personaName = steamId64;
        try {
            const summaryRes = await fetch(
                `https://api.steampowered.com/ISteamUser/GetPlayerSummaries/v2/?key=${apiKey}&steamids=${steamId64}`
            );
            const summaryData = await summaryRes.json();
            personaName = summaryData.response?.players?.[0]?.personaname || steamId64;
        } catch (err) {
            console.error(err, 'Failed to fetch persona name');
            logError(err, 'Failed to fetch persona name');
        }

        // save user
        db.prepare(`
            INSERT INTO users (discord_id, steam_id, steam_name, total_hours, last_updated)
            VALUES (?, ?, ?, ?, ?)
            ON CONFLICT(discord_id) DO UPDATE SET
                steam_id = excluded.steam_id,
                steam_name = excluded.steam_name,
                total_hours = excluded.total_hours,
                last_updated = excluded.last_updated
        `).run(discordId, steamId64, personaName, totalHours, Date.now());

        // save games
        const insertGame = db.prepare(`
            INSERT INTO user_games (discord_id, app_id, name, playtime_minutes)
            VALUES (?, ?, ?, ?)
            ON CONFLICT(discord_id, app_id) DO UPDATE SET
                name = excluded.name,
                playtime_minutes = excluded.playtime_minutes
        `);

        const insertMany = db.transaction((games) => {
            for (const game of games) {
                const minutes = game.playtime_forever || 0;
                if (minutes === 0) continue;
                insertGame.run(discordId, game.appid, game.name || 'Unknown', minutes);
            }
        });

        insertMany(games);

        await interaction.editReply(
            `Linked Steam account **${personaName}** (\`${steamId64}\`).\n` +
            `Total playtime: **${totalHours.toLocaleString()}** hours across **${games.filter(g => (g.playtime_forever || 0) > 0).length}** games.\n\n` +
            `Note: Steam may still return games you've hidden on your profile. Use /steam hide to exclude them from leaderboards.`
        );
    } catch (err) {
        console.error(err, 'Steam link failed');
        logError(err, 'Steam link failed');
        await interaction.editReply('Failed to fetch or save Steam data.');
    }
}

async function handleUnlink(interaction) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    const discordId = interaction.user.id;

    const existing = db.prepare('SELECT steam_id FROM users WHERE discord_id = ?').get(discordId);
    if (!existing) {
        return interaction.editReply('You do not have a Steam account linked.');
    }

    const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
            .setCustomId('confirm_unlink')
            .setLabel('Confirm Unlink')
            .setStyle(ButtonStyle.Danger),
        new ButtonBuilder()
            .setCustomId('cancel_unlink')
            .setLabel('Cancel')
            .setStyle(ButtonStyle.Secondary)
    );

    const message = await interaction.editReply({
        content: 'Are you sure you want to unlink your Steam account? This will delete your data.',
        components: [row]
    });

    const collector = message.createMessageComponentCollector({
        componentType: ComponentType.Button,
        time: 30_000
    });

    collector.on('collect', async (i) => {
        if (i.user.id !== discordId) {
            return i.reply({ content: 'This isn\'t your confirmation.', flags: MessageFlags.Ephemeral });
        }

        if (i.customId === 'confirm_unlink') {
            db.prepare('DELETE FROM user_games WHERE discord_id = ?').run(discordId);
            db.prepare('DELETE FROM hidden_games WHERE discord_id = ?').run(discordId);
            db.prepare('DELETE FROM users WHERE discord_id = ?').run(discordId);

            await i.update({
                content: 'Your Steam account has been unlinked.',
                components: []
            });
        } else {
            await i.update({
                content: 'Unlink cancelled.',
                components: []
            });
        }
        collector.stop();
    });

    collector.on('end', (collected) => {
        if (collected.size === 0) {
            interaction.editReply({
                content: 'Unlink timed out.',
                components: []
            }).catch(() => {});
        }
    });
}

async function handleRefresh(interaction) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    const discordId = interaction.user.id;
    const apiKey = process.env.STEAM_API_KEY;

    // cooldown check
    const lastRefresh = refreshCooldowns.get(discordId);
    if (lastRefresh && Date.now() - lastRefresh < REFRESH_COOLDOWN) {
        const remaining = Math.ceil((REFRESH_COOLDOWN - (Date.now() - lastRefresh)) / 1000);
        return interaction.editReply(`Please wait **${remaining}** seconds before refreshing again.`);
    }

    const user = db.prepare('SELECT steam_id FROM users WHERE discord_id = ?').get(discordId);
    if (!user) {
        return interaction.editReply('You do not have a Steam account linked. Use `/steam link` first.');
    }

    const steamId64 = user.steam_id;

    try {
        // fetch fresh games
        const gamesRes = await fetch(
            `https://api.steampowered.com/IPlayerService/GetOwnedGames/v0001/?key=${apiKey}&steamid=${steamId64}&format=json&include_played_free_games=1&include_appinfo=1`
        );
        const gamesData = await gamesRes.json();

        if (!gamesData.response || gamesData.response.game_count === undefined) {
            return interaction.editReply('Could not fetch games. Your profile may be private.');
        }

        const games = gamesData.response.games || [];
        const currentAppIds = new Set(games.map(g => g.appid));

        const existingRows = db.prepare('SELECT app_id FROM user_games WHERE discord_id = ?').all(discordId);
        const existingAppIds = new Set(existingRows.map(r => r.app_id));

        // find added and removed
        const added = [...currentAppIds].filter(id => {
            const game = games.find(g => g.appid === id);
            return !existingAppIds.has(id) && (game?.playtime_forever || 0) > 0;
        });
        const removed = [...existingAppIds].filter(id => !currentAppIds.has(id));

        const totalMinutes = games.reduce((sum, g) => sum + (g.playtime_forever || 0), 0);
        const totalHours = Math.round(totalMinutes / 60);

        // update user hours
        db.prepare(`
            UPDATE users
            SET total_hours = ?, last_updated = ?
            WHERE discord_id = ?
        `).run(totalHours, Date.now(), discordId);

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
                upsert.run(discordId, game.appid, game.name || 'Unknown', minutes);
            }
        });
        upsertMany(games);

        // remove hidden games
        if (removed.length > 0) {
            const remove = db.prepare('DELETE FROM user_games WHERE discord_id = ? AND app_id = ?');
            const removeMany = db.transaction((ids) => {
                for (const id of ids) remove.run(discordId, id);
            });
            removeMany(removed);
        }

        refreshCooldowns.set(discordId, Date.now());

        let summary = `Refreshed your Steam data.\nTotal playtime: **${totalHours.toLocaleString()}** hours.`;
        if (added.length > 0) summary += `\nAdded **${added.length}** game(s).`;
        if (removed.length > 0) summary += `\nRemoved **${removed.length}** game(s).`;
        if (added.length === 0 && removed.length === 0) summary += `\nNo games added or removed.`;

        await interaction.editReply(summary);
    } catch (err) {
        console.error(err, 'Steam refresh failed');
        logError(err, 'Steam refresh failed');
        await interaction.editReply('Failed to refresh Steam data.');
    }
}

async function handleHide(interaction) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    const discordId = interaction.user.id;
    const appId = interaction.options.getString('game');

    const game = db.prepare('SELECT name FROM user_games WHERE app_id = ? AND discord_id = ?').get(appId, discordId);
    if (!game) {
        return interaction.editReply('You don\'t have that game in your library.');
    }

    db.prepare(`
        INSERT OR IGNORE INTO hidden_games (discord_id, app_id)
        VALUES (?, ?)
    `).run(discordId, appId);

    await interaction.editReply(`**${game.name}** is now hidden from leaderboards.`);
}

async function handleUnhide(interaction) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    const discordId = interaction.user.id;
    const appId = interaction.options.getString('game');

    const result = db.prepare('DELETE FROM hidden_games WHERE discord_id = ? AND app_id = ?').run(discordId, appId);

    if (result.changes === 0) {
        return interaction.editReply('That game wasn\'t hidden.');
    }

    const game = db.prepare('SELECT name FROM user_games WHERE app_id = ? LIMIT 1').get(appId);
    await interaction.editReply(`**${game?.name || 'Game'}** is no longer hidden.`);
}