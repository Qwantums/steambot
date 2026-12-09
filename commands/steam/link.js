const { SlashCommandBuilder, MessageFlags } = require('discord.js');
const db = require('../../database.js');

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
        ),

    async execute(interaction) {
        const sub = interaction.options.getSubcommand();

        if (sub === 'link') {
            await handleLink(interaction);
        } else if (sub === 'unlink') {
            await handleUnlink(interaction);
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

    const existing = db.prepare('SELECT steam_id FROM users WHERE discord_id = ?').get(discordId);
    if (existing) {
        return interaction.editReply(
            `You already have a Steam account linked (\`${existing.steam_id}\`).\nUnlink it first if you want to change it.`
        );
    }

    let identifier = input.trim();

    const urlMatch = identifier.match(/steamcommunity\.com\/(?:id|profiles)\/([a-zA-Z0-9_-]+)/i);
    if (urlMatch) {
        identifier = urlMatch[1];
    } else {
        identifier = identifier.replace(/^https?:\/\//i, '').split('/')[0];
    }

    console.log('Cleaned identifier:', identifier);

    let steamId64;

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
            return interaction.editReply('Failed to contact the Steam API.');
        }
    }

    try {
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

        let personaName = steamId64;
        try {
            const summaryRes = await fetch(
                `https://api.steampowered.com/ISteamUser/GetPlayerSummaries/v2/?key=${apiKey}&steamids=${steamId64}`
            );
            const summaryData = await summaryRes.json();
            personaName = summaryData.response?.players?.[0]?.personaname || steamId64;
        } catch (err) {
            console.error('Failed to fetch persona name:', err);
        }

        db.prepare(`
            INSERT INTO users (discord_id, steam_id, steam_name, total_hours, last_updated)
            VALUES (?, ?, ?, ?, ?)
            ON CONFLICT(discord_id) DO UPDATE SET
                steam_id = excluded.steam_id,
                steam_name = excluded.steam_name,
                total_hours = excluded.total_hours,
                last_updated = excluded.last_updated
        `).run(discordId, steamId64, personaName, totalHours, Date.now());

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
            `Linked Steam account **${personaName}** (\`${steamId64}\`).\nTotal playtime: **${totalHours.toLocaleString()}** hours across **${games.length}** games.`
        );
    } catch (err) {
        console.error(err);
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

    db.prepare('DELETE FROM user_games WHERE discord_id = ?').run(discordId);
    db.prepare('DELETE FROM users WHERE discord_id = ?').run(discordId);

    await interaction.editReply('Your Steam account has been unlinked.');
}