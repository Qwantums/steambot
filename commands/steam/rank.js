const { SlashCommandBuilder, EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, ComponentType, MessageFlags } = require('discord.js');
const db = require('../../database.js');

// member list cache
const memberCache = new Map(); // guildId -> { ids: Set, fetchedAt: number }
const CACHE_TTL = 45_000; // 45 seconds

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
        ),

    async execute(interaction) {
        const sub = interaction.options.getSubcommand();

        // route subcommands
        if (sub === 'me') {
            await handleMe(interaction);
        } else if (sub === 'leaderboard') {
            await handleLeaderboard(interaction);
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

    // find user rank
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

        // top player avatar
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

    // button collector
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