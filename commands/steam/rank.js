const { SlashCommandBuilder, EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, ComponentType, MessageFlags } = require('discord.js');
const db = require('../../database.js');

// member list cache
const memberCache = new Map();
const CACHE_TTL = 2 * 60 * 60 * 1000;

async function getServerMemberIds(guild) {
    const cached = memberCache.get(guild.id);
    if (cached && Date.now() - cached.fetchedAt < CACHE_TTL) {
        return cached.ids;
    }

    try {
        await guild.members.fetch();
        const ids = new Set(guild.members.cache.keys());
        memberCache.set(guild.id, { ids, fetchedAt: Date.now() });
        return ids;
    } catch (err) {
        console.warn('Member fetch rate limited, using stale cache:', err.message);
        return cached?.ids || new Set(guild.members.cache.keys());
    }
}

function getGameById(appId) {
    return db.prepare('SELECT app_id, name FROM user_games WHERE app_id = ? LIMIT 1').get(appId);
}

module.exports = {
    data: new SlashCommandBuilder()
        .setName('rank')
        .setDescription('Steam playtime rankings')
        .addSubcommand(sub =>
            sub
                .setName('me')
                .setDescription('Show your personal rank in this server')
        )
        .addSubcommand(sub =>
            sub
                .setName('leaderboard')
                .setDescription('Show the server leaderboard')
        )
        .addSubcommand(sub =>
            sub
                .setName('global')
                .setDescription('Show your global rank')
        )
        .addSubcommand(sub =>
            sub
                .setName('globalleaderboard')
                .setDescription('Show the global leaderboard')
        )
        .addSubcommand(sub =>
            sub
                .setName('game')
                .setDescription('Your rank in a specific game')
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
                .setName('gameleaderboard')
                .setDescription('Server leaderboard for a specific game')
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

        if (sub === 'me') {
            await handleMe(interaction);
        } else if (sub === 'leaderboard') {
            await handleLeaderboard(interaction);
        } else if (sub === 'global') {
            await handleGlobal(interaction);
        } else if (sub === 'globalleaderboard') {
            await handleGlobalLeaderboard(interaction);
        } else if (sub === 'game') {
            await handleGame(interaction);
        } else if (sub === 'gameleaderboard') {
            await handleGameLeaderboard(interaction);
        }
    },
};

async function handleMe(interaction) {
    await interaction.deferReply();

    const guild = interaction.guild;
    const userId = interaction.user.id;

    const memberIds = await getServerMemberIds(guild);

    const rows = db.prepare(`
        SELECT discord_id, steam_name, total_hours
        FROM users
        WHERE total_hours > 0
        ORDER BY total_hours DESC
    `).all();

    const serverRows = rows.filter(row => memberIds.has(row.discord_id));
    const userIndex = serverRows.findIndex(row => row.discord_id === userId);

    if (userIndex === -1) {
        return interaction.editReply('You are not on the leaderboard yet. Use `/steam link` to link your Steam account.');
    }

    const userRow = serverRows[userIndex];
    const rank = userIndex + 1;
    const hours = Math.round(userRow.total_hours).toLocaleString();
    const steamName = userRow.steam_name || 'Unknown';

    const embed = new EmbedBuilder()
        .setTitle('Your Steam Rank')
        .setColor(0x1b2838)
        .setDescription(
            `**#${rank}** in **${guild.name}**\n` +
            `**${hours}** hours\n` +
            `Steam: **${steamName}**`
        )
        .setThumbnail(interaction.user.displayAvatarURL({ size: 128 }));

    await interaction.editReply({ embeds: [embed] });
}

async function handleGlobal(interaction) {
    await interaction.deferReply();

    const userId = interaction.user.id;

    const rows = db.prepare(`
        SELECT discord_id, steam_name, total_hours
        FROM users
        WHERE total_hours > 0
        ORDER BY total_hours DESC
    `).all();

    const userIndex = rows.findIndex(row => row.discord_id === userId);

    if (userIndex === -1) {
        return interaction.editReply('You are not on the global leaderboard yet. Use `/steam link` to link your Steam account.');
    }

    const userRow = rows[userIndex];
    const rank = userIndex + 1;
    const hours = Math.round(userRow.total_hours).toLocaleString();
    const steamName = userRow.steam_name || 'Unknown';

    const embed = new EmbedBuilder()
        .setTitle('Your Global Steam Rank')
        .setColor(0x1b2838)
        .setDescription(
            `**#${rank}** globally (including users hidden from the public leaderboard)\n` +
            `**${hours}** hours\n` +
            `Steam: **${steamName}**`
        )
        .setThumbnail(interaction.user.displayAvatarURL({ size: 128 }));

    await interaction.editReply({ embeds: [embed] });
}

async function handleLeaderboard(interaction) {
    await interaction.deferReply();

    const guild = interaction.guild;
    const userId = interaction.user.id;

    const memberIds = await getServerMemberIds(guild);

    const rows = db.prepare(`
        SELECT discord_id, steam_name, total_hours
        FROM users
        WHERE total_hours > 0
        ORDER BY total_hours DESC
    `).all();

    const serverRows = rows.filter(row => memberIds.has(row.discord_id));
    const top50 = serverRows.slice(0, 50);

    if (top50.length === 0) {
        return interaction.editReply('No linked Steam accounts with playtime in this server yet.');
    }

    const userIndex = serverRows.findIndex(row => row.discord_id === userId);
    const userRank = userIndex !== -1 ? userIndex + 1 : null;
    const userRow = userIndex !== -1 ? serverRows[userIndex] : null;

    const pageSize = 10;
    const totalPages = Math.ceil(top50.length / pageSize);
    let currentPage = 0;

    const generateEmbed = async (page) => {
        const start = page * pageSize;
        const end = start + pageSize;
        const pageRows = top50.slice(start, end);

        const embed = new EmbedBuilder()
            .setTitle(`🏆 Top Steam Playtime — ${guild.name}`)
            .setColor(0x1b2838)
            .setFooter({ text: `Page ${page + 1}/${totalPages} • Top ${top50.length}` });

        if (page === 0 && top50.length > 0) {
            const topMember = guild.members.cache.get(top50[0].discord_id);
            if (topMember) {
                embed.setThumbnail(topMember.user.displayAvatarURL({ size: 128 }));
            }
        }

        let rankSection = '';
        if (userRank && userRow) {
            const userHours = Math.round(userRow.total_hours).toLocaleString();
            const userSteam = userRow.steam_name ? ` (${userRow.steam_name})` : '';
            rankSection = `**Your Rank:** **#${userRank}** <@${userId}>${userSteam} — \`${userHours}\` hrs\n\n`;
        } else {
            rankSection = `**Your Rank:** Not on the leaderboard yet. Use \`/steam link\` to join!\n\n`;
        }

        const lines = pageRows.map((row, i) => {
            const rank = start + i + 1;
            const hours = Math.round(row.total_hours).toLocaleString();
            const steam = row.steam_name ? ` (${row.steam_name})` : '';
            return `**${rank}.** <@${row.discord_id}>${steam} — \`${hours}\` hrs`;
        });

        embed.setDescription(rankSection + lines.join('\n'));
        return embed;
    };

    const generateButtons = (page) => {
        return new ActionRowBuilder().addComponents(
            new ButtonBuilder()
                .setCustomId('prev')
                .setLabel('◀ Previous')
                .setStyle(ButtonStyle.Secondary)
                .setDisabled(page === 0),
            new ButtonBuilder()
                .setCustomId('next')
                .setLabel('Next ▶')
                .setStyle(ButtonStyle.Secondary)
                .setDisabled(page === totalPages - 1)
        );
    };

    const message = await interaction.editReply({
        embeds: [await generateEmbed(currentPage)],
        components: [generateButtons(currentPage)],
        allowedMentions: { parse: [] }
    });

    const collector = message.createMessageComponentCollector({
        componentType: ComponentType.Button,
        time: 120_000
    });

    collector.on('collect', async (i) => {
        if (i.user.id !== userId) {
            return i.reply({ content: 'Only the person who ran the command can use these buttons.', flags: MessageFlags.Ephemeral });
        }

        if (i.customId === 'prev' && currentPage > 0) currentPage--;
        if (i.customId === 'next' && currentPage < totalPages - 1) currentPage++;

        await i.update({
            embeds: [await generateEmbed(currentPage)],
            components: [generateButtons(currentPage)],
            allowedMentions: { parse: [] }
        });
    });

    collector.on('end', () => {
        message.edit({ components: [] }).catch(() => {});
    });
}

async function handleGlobalLeaderboard(interaction) {
    await interaction.deferReply();

    const userId = interaction.user.id;

    const rows = db.prepare(`
        SELECT discord_id, steam_name, total_hours
        FROM users
        WHERE total_hours > 0 AND (hide_from_global = 0 OR hide_from_global IS NULL)
        ORDER BY total_hours DESC
    `).all();

    const top50 = rows.slice(0, 50);

    if (top50.length === 0) {
        return interaction.editReply('No linked Steam accounts yet.');
    }

    const userIndex = rows.findIndex(row => row.discord_id === userId);
    const userRank = userIndex !== -1 ? userIndex + 1 : null;
    const userRow = userIndex !== -1 ? rows[userIndex] : null;

    const pageSize = 10;
    const totalPages = Math.ceil(top50.length / pageSize);
    let currentPage = 0;

    const generateEmbed = async (page) => {
        const start = page * pageSize;
        const end = start + pageSize;
        const pageRows = top50.slice(start, end);

        const embed = new EmbedBuilder()
            .setTitle('🏆 Global Steam Playtime Leaderboard')
            .setColor(0x1b2838)
            .setFooter({ text: `Page ${page + 1}/${totalPages} • Top ${top50.length}` });

        let rankSection = '';
        if (userRank && userRow) {
            const userHours = Math.round(userRow.total_hours).toLocaleString();
            const userSteam = userRow.steam_name ? ` (${userRow.steam_name})` : '';
            rankSection = `**Your Rank:** **#${userRank}** <@${userId}>${userSteam} — \`${userHours}\` hrs\n\n`;
        } else {
            rankSection = `**Your Rank:** Not on the leaderboard yet. Use \`/steam link\` to join!\n\n`;
        }

        const lines = pageRows.map((row, i) => {
            const rank = start + i + 1;
            const hours = Math.round(row.total_hours).toLocaleString();
            const steam = row.steam_name ? ` (${row.steam_name})` : '';
            return `**${rank}.** <@${row.discord_id}>${steam} — \`${hours}\` hrs`;
        });

        embed.setDescription(rankSection + lines.join('\n'));
        return embed;
    };

    const generateButtons = (page) => {
        return new ActionRowBuilder().addComponents(
            new ButtonBuilder()
                .setCustomId('prev')
                .setLabel('◀ Previous')
                .setStyle(ButtonStyle.Secondary)
                .setDisabled(page === 0),
            new ButtonBuilder()
                .setCustomId('next')
                .setLabel('Next ▶')
                .setStyle(ButtonStyle.Secondary)
                .setDisabled(page === totalPages - 1)
        );
    };

    const message = await interaction.editReply({
        embeds: [await generateEmbed(currentPage)],
        components: [generateButtons(currentPage)],
        allowedMentions: { parse: [] }
    });

    const collector = message.createMessageComponentCollector({
        componentType: ComponentType.Button,
        time: 120_000
    });

    collector.on('collect', async (i) => {
        if (i.user.id !== userId) {
            return i.reply({ content: 'Only the person who ran the command can use these buttons.', flags: MessageFlags.Ephemeral });
        }

        if (i.customId === 'prev' && currentPage > 0) currentPage--;
        if (i.customId === 'next' && currentPage < totalPages - 1) currentPage++;

        await i.update({
            embeds: [await generateEmbed(currentPage)],
            components: [generateButtons(currentPage)],
            allowedMentions: { parse: [] }
        });
    });

    collector.on('end', () => {
        message.edit({ components: [] }).catch(() => {});
    });
}

async function handleGame(interaction) {
    await interaction.deferReply();

    const appId = interaction.options.getString('game');
    const game = getGameById(appId);
    if (!game) return interaction.editReply('Game not found.');

    const guild = interaction.guild;
    const userId = interaction.user.id;
    const memberIds = await getServerMemberIds(guild);

    const rows = db.prepare(`
        SELECT ug.discord_id, ug.playtime_minutes
        FROM user_games ug
        LEFT JOIN hidden_games hg 
            ON hg.discord_id = ug.discord_id AND hg.app_id = ug.app_id
        WHERE ug.app_id = ? 
            AND ug.playtime_minutes > 0 
            AND hg.app_id IS NULL
        ORDER BY ug.playtime_minutes DESC
    `).all(game.app_id);

    const serverRows = rows.filter(r => memberIds.has(r.discord_id) && r.playtime_minutes > 0);
    const userIndex = serverRows.findIndex(r => r.discord_id === userId);

    if (userIndex === -1) {
        return interaction.editReply(`You have no recorded time in **${game.name}**.`);
    }

    const hours = Math.round(serverRows[userIndex].playtime_minutes / 60);
    await interaction.editReply(
        `You are **#${userIndex + 1}** in **${game.name}** with **${hours.toLocaleString()}** hours.`
    );
}

async function handleGameLeaderboard(interaction) {
    await interaction.deferReply();

    const appId = interaction.options.getString('game');
    const game = getGameById(appId);
    if (!game) return interaction.editReply('Game not found.');

    const guild = interaction.guild;
    const memberIds = await getServerMemberIds(guild);

    const rows = db.prepare(`
        SELECT ug.discord_id, ug.playtime_minutes
        FROM user_games ug
        LEFT JOIN hidden_games hg 
            ON hg.discord_id = ug.discord_id AND hg.app_id = ug.app_id
        WHERE ug.app_id = ? 
            AND ug.playtime_minutes > 0 
            AND hg.app_id IS NULL
        ORDER BY ug.playtime_minutes DESC
        LIMIT 15
    `).all(game.app_id);

    const serverRows = rows.filter(r => memberIds.has(r.discord_id));

    if (serverRows.length === 0) {
        return interaction.editReply(`No one in this server has played **${game.name}**.`);
    }

    const lines = serverRows.map((row, i) => {
        const hours = Math.round(row.playtime_minutes / 60);
        return `**${i + 1}.** <@${row.discord_id}> — \`${hours.toLocaleString()}\` hrs`;
    });

    const embed = new EmbedBuilder()
        .setTitle(`🏆 ${game.name}`)
        .setColor(0x1b2838)
        .setDescription(lines.join('\n'))
        .setFooter({ text: guild.name });

    await interaction.editReply({ embeds: [embed], allowedMentions: { parse: [] } });
}