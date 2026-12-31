require('./errorLog'); // record errors for /owner errors (load first)
const { Collection, REST, Routes, Events, AuditLogEvent, EmbedBuilder} = require('discord.js');
const fs = require('fs')
const sqlite3 = require("sqlite3");
const { token, ownerGuildId } = require('./config.json')
const ownerCommand = require('./owner/Owner.js');
const { client } = require("./constants");
const { tableExists, eventState } = require("./commonFunctions");
const { sendLog } = require("./logRouter");
const premium = require("./premium");
const { resetProfile } = require("./commands/WhiteLabel.js");

const commands = fs.readdirSync('./commands').filter(file => file.endsWith('.js'));
const eventFiles = fs.readdirSync('./events').filter(file => file.endsWith('.js'));
const eventHandlers = {};
for (const file of eventFiles) {
    const event = file.replace('.js', '');
    eventHandlers[event] = require(`./events/${file}`)[event]
}

client.commands = new Collection;
new sqlite3.Database('./config.db', (err) => {if (err) {console.log(err.message);}});
const rest = new REST({ version: '10' }).setToken(token);

for (const file of commands) {
    const command = require(`./commands/${file}`);
    client.commands.set(command.data.name, command)
}
client.commands.set(ownerCommand.data.name, ownerCommand)

async function registerCommands(){
    const commandData = []
    for (const file of commands) {
        if (!client.application?.owner) await client.application?.fetch();
        const command = require(`./commands/${file}`);
        commandData.push(command.data.toJSON());
    }

    (async () => {
        try {
            console.log(`Started refreshing ${commandData.length} application (/) commands.`);
            // Upsert each command so slash commands from other software sharing
            // this bot token (e.g. a modmail bot) are left untouched.
            for (const cmd of commandData) {
                await rest.post(
                    Routes.applicationCommands(client.application.id),
                    {body: cmd},
                );
            }
            console.log(`Successfully reloaded ${commandData.length} application (/) commands.`);

            // The owner dashboard only exists in the owner's own server.
            if (ownerGuildId) {
                await rest.post(
                    Routes.applicationGuildCommands(client.application.id, ownerGuildId),
                    {body: ownerCommand.data.toJSON()},
                );
                console.log(`Registered /owner in server ${ownerGuildId}.`);
            } else {
                console.log('Tip: add "ownerGuildId" to config.json to get the /owner dashboard in your server.');
            }
        } catch (error) {
            console.error(error);
        }
    })().then();
}

client.on(Events.InteractionCreate, async interaction => {
    if (interaction.isChatInputCommand()) {
        const command = interaction.client.commands.get(interaction.commandName);

        if (!command) {
            console.error(`No command matching ${interaction.commandName} was found.`);
            return;
        }

        try {
            await command.execute(interaction);
        } catch (error) {
            console.error(`Error executing ${interaction.commandName}`);
            console.error(error);
        }
    }

    if(interaction.isAutocomplete()) {
        const command = interaction.client.commands.get(interaction.commandName)

        if (!command) {
            console.error(`No command matching ${interaction.commandName} was found.`);
            return;
        }
        try {
            await command.autocomplete(interaction);
        } catch (error) {
            console.error(`Error executing ${interaction.commandName}`);
            console.error(error);
        }
    }

});

client.on(Events.Error, (error) => console.error(error));

client.login(token).then(registerCommands);

// When the bot is removed from a server, delete that server's saved settings.
client.on(Events.GuildDelete, (guild) => {
    const db = new sqlite3.Database('./config.db', (err) => {if (err) {console.log(err.message);}});
    db.run(`DROP TABLE IF EXISTS "${guild.id}"`, (err) => {
        if (err) console.log(err.message);
        db.close();
    });
    ownerCommand.onGuildDelete(guild.id).catch(console.error);
    premium.forgetLogCopies(guild.id).catch(console.error);
});

// Blacklisted servers (or servers owned by a blacklisted user) are left straight away.
client.on(Events.GuildCreate, (guild) => {
    ownerCommand.enforceBlacklist(guild).catch(console.error);
});

client.on(Events.ClientReady, async () => {
    // Catch any blacklisted servers that added the bot while it was offline.
    for (const guild of client.guilds.cache.values()) {
        await ownerCommand.enforceBlacklist(guild).catch(console.error);
    }
    // Once an hour, tell servers whose Premium has just run out (once each).
    const premiumSweep = async () => {
        for (const p of await premium.endedUnnotified()) {
            const guild = client.guilds.cache.get(p.guildId);
            if (guild) {
                try {
                    const logChannel = guild.channels.cache.get(await eventState(guild.id, 'logChannel'));
                    await logChannel?.send({embeds: [new EmbedBuilder().setColor(0xFF8A3D).setTitle('Logwarden Premium has ended')
                        .setDescription(`Premium for **${guild.name}** ran out <t:${Math.floor(p.expiresAt / 1000)}:R>. Logs now go to this channel with the default colours, and ignored channels and roles are logged again.\n\nYour Premium settings are saved. Redeem a new code with \`/premium redeem\` to get them back.`)]});
                } catch (e) { e.guild = guild; console.log(e); }
            }
            await premium.markEndNotified(p.guildId);
        }
        // Log copies for tamper alerts are only kept for a while.
        await premium.pruneLogCopies();
        // White label: put the bot's normal look back and tell the server, once.
        for (const w of await premium.wlEndedUnnotified()) {
            const guild = client.guilds.cache.get(w.guildId);
            if (guild) {
                try { await resetProfile(guild); } catch (e) { e.guild = guild; console.log(e); }
                try {
                    const logChannel = guild.channels.cache.get(await eventState(guild.id, 'logChannel'));
                    await logChannel?.send({embeds: [new EmbedBuilder().setColor(0xFF8A3D).setTitle('Logwarden White Label has ended')
                        .setDescription(`White label for **${guild.name}** ran out <t:${Math.floor(w.expiresAt / 1000)}:R>. The bot's name and look here, and your log footers, are back to Logwarden's.\n\nRedeem a new white label code with \`/whitelabel redeem\` to turn it back on, then set your look again with \`/whitelabel profile\`.`)]});
                } catch (e) { e.guild = guild; console.log(e); }
            }
            await premium.wlMarkEndNotified(w.guildId);
        }
    };
    premiumSweep().catch(console.error);
    setInterval(() => premiumSweep().catch(console.error), 60 * 60 * 1000);
    client.user.setPresence({ activities: [{ name: `Keeping an eye on events across ${client.guilds.cache.size} servers` }] });
})

client.on(Events.GuildAuditLogEntryCreate, async (AuditEntry, Guild) => {
    if(!(await tableExists(Guild.id))) return;
    let Embed = new EmbedBuilder()

    const eventMap = {
        [AuditLogEvent.ChannelCreate]: { event: 'channelCreate', handler: eventHandlers["ChannelCreate"]},
        [AuditLogEvent.ChannelDelete]: { event: 'channelDelete', handler: eventHandlers["ChannelDelete"]},
        [AuditLogEvent.ChannelUpdate]: { event: 'channelUpdate', handler: eventHandlers["ChannelUpdate"]},
        [AuditLogEvent.MemberBanAdd]: { event: 'guildBanAdd', handler: eventHandlers["GuildBanAdd"]},
        [AuditLogEvent.MemberBanRemove]: { event: 'guildBanRemove', handler: eventHandlers["GuildBanRemove"]},
        [AuditLogEvent.EmojiCreate]: { event: 'guildEmojiCreate', handler: eventHandlers["GuildEmojiCreate"]},
        [AuditLogEvent.EmojiDelete]: { event: 'guildEmojiDelete', handler: eventHandlers["GuildEmojiDelete"]},
        [AuditLogEvent.EmojiUpdate]: { event: 'guildEmojiUpdate', handler: eventHandlers["GuildEmojiUpdate"]},
        [AuditLogEvent.MemberKick]: { event: 'guildMemberRemove', handler: eventHandlers["GuildMemberRemove"]},
        [AuditLogEvent.RoleCreate]: { event: 'guildRoleCreate', handler: eventHandlers["GuildRoleCreate"]},
        [AuditLogEvent.RoleDelete]: { event: 'guildRoleDelete', handler: eventHandlers["GuildRoleDelete"]},
        [AuditLogEvent.RoleUpdate]: { event: 'guildRoleUpdate', handler: eventHandlers["GuildRoleUpdate"]},
        [AuditLogEvent.StickerCreate]: { event: 'guildStickerCreate', handler: eventHandlers["GuildStickerCreate"]},
        [AuditLogEvent.StickerDelete]: { event: 'guildStickerDelete', handler: eventHandlers["GuildStickerDelete"]},
        [AuditLogEvent.StickerUpdate]: { event: 'guildStickerUpdate', handler: eventHandlers["GuildStickerUpdate"]},
        [AuditLogEvent.GuildUpdate]: { event: 'guildUpdate', handler: eventHandlers["GuildUpdate"]},
    }

    if (!eventMap[AuditEntry.action] || !(await eventState(Guild.id, eventMap[AuditEntry.action].event))) return;

    try {
        await eventMap[AuditEntry.action].handler(AuditEntry, Guild, Embed);
        Embed.setTimestamp()
        // Ignore rules look at who did it, and at the channel or member it was done to.
        const channelEvent = ['channelCreate', 'channelDelete', 'channelUpdate'].includes(eventMap[AuditEntry.action].event);
        await sendLog(Guild, eventMap[AuditEntry.action].event, {embeds: [Embed]}, {
            channelId: channelEvent ? AuditEntry.targetId : null,
            userIds: [AuditEntry.executorId, channelEvent ? null : AuditEntry.targetId],
        });
    } catch (e) {
        e.guild = Guild;
        console.log(e)
    }

})