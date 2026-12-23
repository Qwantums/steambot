require('dotenv').config();
require('./database.js');

const { Client, Events, GatewayIntentBits, Collection, MessageFlags } = require('discord.js');
const fs = require('node:fs');
const path = require('node:path');
const { startScheduler } = require('./utils/scheduledUpdate.js');
const db = require('./database.js');
const { logError } = require('./utils/logger.js');

// bot client setup
const client = new Client({
    intents: [
        GatewayIntentBits.Guilds,
        GatewayIntentBits.GuildMembers
    ]
});
client.commands = new Collection();

// load commands from folders
const commandsPath = path.join(__dirname, 'commands');
const commandFolders = fs.readdirSync(commandsPath);

for (const folder of commandFolders) {
    const folderPath = path.join(commandsPath, folder);
    if (!fs.statSync(folderPath).isDirectory()) continue;

    const commandFiles = fs.readdirSync(folderPath).filter(file => file.endsWith('.js'));
    for (const file of commandFiles) {
        const filePath = path.join(folderPath, file);
        const command = require(filePath);
        if ('data' in command && 'execute' in command) {
            client.commands.set(command.data.name, command);
        } else {
            console.log(`[WARNING] ${filePath} is missing "data" or "execute".`);
        }
    }
}

// ready log
client.once(Events.ClientReady, (readyClient) => {
    console.log(`Ready! Logged in as ${readyClient.user.tag}`);
    startScheduler();
});

// handle interactions
client.on(Events.InteractionCreate, async interaction => {
    // autocomplete for game names
    if (interaction.isAutocomplete()) {
        const focused = interaction.options.getFocused().toLowerCase();

        const games = db.prepare(`
            SELECT DISTINCT app_id, name 
            FROM user_games 
            WHERE name LIKE ? 
            ORDER BY name 
            LIMIT 25
        `).all(`%${focused}%`);

        const choices = games.map(g => ({
            name: g.name.slice(0, 100),
            value: g.app_id.toString()
        }));

        await interaction.respond(choices);
        return;
    }

    // slash commands
    if (!interaction.isChatInputCommand()) return;

    const command = interaction.client.commands.get(interaction.commandName);
    if (!command) return;

    try {
        await command.execute(interaction);
    } catch (err) {
        console.error(err);
        logError(err, `Command failed: ${interaction.commandName}`);
        const reply = { content: 'There was an error while executing this command!', flags: MessageFlags.Ephemeral };
        if (interaction.replied || interaction.deferred) {
            await interaction.followUp(reply);
        } else {
            await interaction.reply(reply);
        }
    }
});

// login
client.login(process.env.DISCORD_TOKEN);

// clean shutdown
process.on('SIGINT', () => {
    console.log('Shutting down');
    client.destroy();
    process.exit(0);
});