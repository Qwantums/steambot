const { SlashCommandBuilder, EmbedBuilder, MessageFlags } = require('discord.js');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('help')
        .setDescription('Show bot commands and info'),

    async execute(interaction) {
        const embed = new EmbedBuilder()
            .setTitle('Steam Leaderboard Help')
            .setColor(0x1b2838)
            .setDescription('Link your Steam account and compete on playtime leaderboards.')
            .addFields(
                {
                    name: 'Account',
                    value: 
                        '`/steam link` — Link your Steam account\n' +
                        '`/steam unlink` — Unlink (with confirmation)\n' +
                        '`/steam refresh` — Update your playtime\n' +
                        '`/steam hide` — Hide a game from leaderboards\n' +
                        '`/steam unhide` — Unhide a game\n' +
                        '`/steam globalvisibility` — Toggle global leaderboard visibility'
                },
                {
                    name: 'Ranks',
                    value:
                        '`/rank me` — Your rank in this server\n' +
                        '`/rank leaderboard` — Server leaderboard\n' +
                        '`/rank global` — Your global rank\n' +
                        '`/rank globalleaderboard` — Global leaderboard\n' +
                        '`/rank game` — Your rank in a specific game\n' +
                        '`/rank gameleaderboard` — Server leaderboard for a game'
                },
                {
                    name: 'Notes',
                    value:
                        '• Games you hide with `/steam hide` are excluded from per-game leaderboards.\n' +
                        '• You can opt out of the public global leaderboard but still check your own rank.\n' +
                        '• Steam may still return games set to private on your profile.'
                }
            )
            .setFooter({ text: 'Steam Leaderboard' });

        await interaction.reply({ 
            embeds: [embed],
            flags: MessageFlags.Ephemeral
        });
    },
};