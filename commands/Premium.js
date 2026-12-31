const { SlashCommandBuilder, PermissionFlagsBits, MessageFlags, EmbedBuilder, ChannelType } = require('discord.js');
const premium = require('../premium');

const PREMIUM_PAGE = 'https://tomg12345667.github.io/sturdy-waffle/premium.html';
const GOLD = 0xFFC861;
const MAX_IGNORES = 25;
const reply = (i, payload) => i.reply({ ...payload, flags: MessageFlags.Ephemeral });
const ts = (ms, style = 'R') => `<t:${Math.floor(ms / 1000)}:${style}>`;

// Simple guard against guessing codes: 5 wrong tries per server per 10 minutes.
const failures = new Map();
function tooManyFailures(guildId) {
    const now = Date.now();
    const list = (failures.get(guildId) || []).filter(t => now - t < 10 * 60 * 1000);
    failures.set(guildId, list);
    return list.length >= 5;
}

const notPremium = (i) => reply(i, {
    content: `⭐ That's a **Logwarden Premium** feature. If you have a code, use \`/premium redeem\`. ` +
        `Codes come from the Logwarden team: [learn more](${PREMIUM_PAGE}).`,
});

function botCanPost(channel) {
    const p = channel.permissionsFor(channel.guild.members.me);
    return ['ViewChannel', 'SendMessages', 'EmbedLinks'].filter(f => !p?.has(PermissionFlagsBits[f]));
}

async function status(i) {
    const p = await premium.get(i.guildId);
    const embed = new EmbedBuilder().setColor(GOLD).setTitle('⭐ Logwarden Premium');
    if (!p || !p.active) {
        embed.setDescription((p?.expiresAt ? `Premium ended ${ts(p.expiresAt)}. Your Premium settings are saved and come back if you redeem another code.\n\n` : 'This server doesn\'t have Premium.\n\n') +
            `**Premium adds:**\n• Separate log channels for messages, members, server and voice\n• Ignore chosen channels and roles\n• Your own log colour and a Premium badge\n• Log tamper alerts: a DM with the full log if someone deletes one\n\n` +
            `Have a code? Use \`/premium redeem\`. Each code gives ${premium.DAYS_PER_CODE} days. [Learn more](${PREMIUM_PAGE})`);
        return reply(i, { embeds: [embed] });
    }
    const routes = Object.keys(premium.CATEGORIES).map(c =>
        `**${premium.CATEGORY_NAMES[c]}:** ${p.routes[c] ? `<#${p.routes[c]}>` : 'main log channel'}`).join('\n');
    embed.setDescription(premium.isLifetime(p.expiresAt) ? `Active **for life**${p.ownerServer ? ' (this is the Logwarden owner\'s server)' : ''}. No codes needed.` : `Active ${premium.endText(p.expiresAt)}. Redeem another code any time to add ${premium.DAYS_PER_CODE} more days.`)
        .addFields(
            { name: 'Log channels (`/premium channel`)', value: routes },
            { name: 'Ignored channels (`/premium ignore`)', value: p.ignoredChannels.map(id => `<#${id}>`).join(', ') || 'none', inline: true },
            { name: 'Ignored roles', value: p.ignoredRoles.map(id => `<@&${id}>`).join(', ') || 'none', inline: true },
            { name: 'Log colour (`/premium colour`)', value: p.color || 'default', inline: true },
            { name: 'Log tamper alerts (`/premium tamperalerts`)', value: p.tamperAlerts ? '🚨 On: you get a DM with the full log if someone deletes one' : 'Off', inline: true },
        );
    if (p.color) embed.setColor(parseInt(p.color.slice(1), 16));
    return reply(i, { embeds: [embed] });
}

async function redeem(i) {
    if (tooManyFailures(i.guildId)) return reply(i, { content: 'Too many wrong codes. Try again in a few minutes.' });
    const res = await premium.redeem(i.options.getString('code'), i.guildId);
    if (!res.ok) {
        if (res.reason !== 'wrongType' && res.reason !== 'lifetime') failures.get(i.guildId).push(Date.now());
        if (res.reason === 'wrongType') return reply(i, { content: 'That\'s a **white label** code. Redeem it with `/whitelabel redeem`.' });
        if (res.reason === 'lifetime') return reply(i, { content: 'This server already has **lifetime** Premium, so your code wasn\'t used. Keep it for another server.' });
        return reply(i, { content: res.reason === 'used' ? 'That code has already been used.' : 'That code isn\'t valid. Check it and try again.' });
    }
    console.log(`Premium code redeemed in ${i.guildId} by ${i.user.id}`);
    return reply(i, {
        embeds: [new EmbedBuilder().setColor(GOLD).setTitle('⭐ Premium activated')
            .setDescription(`**${i.guild.name}** has Logwarden Premium ${premium.endText(res.expiresAt)}.\n\n` +
                `Try \`/premium channel\`, \`/premium ignore\` and \`/premium colour\`. See everything with \`/premium status\`.`)],
    });
}

async function channel(i) {
    if (!(await premium.isActive(i.guildId))) return notPremium(i);
    const cat = i.options.getString('category');
    const ch = i.options.getChannel('channel');
    const p = await premium.get(i.guildId);
    const routes = { ...p.routes };
    if (!ch) {
        delete routes[cat];
        await premium.setField(i.guildId, 'routes', routes);
        return reply(i, { content: `**${premium.CATEGORY_NAMES[cat]}** logs go to the main log channel again.` });
    }
    const missing = botCanPost(ch);
    if (missing.length) return reply(i, { content: `I need ${missing.join(', ')} in ${ch} first.` });
    routes[cat] = ch.id;
    await premium.setField(i.guildId, 'routes', routes);
    return reply(i, { content: `**${premium.CATEGORY_NAMES[cat]}** logs now go to ${ch}.` });
}

async function ignore(i) {
    if (!(await premium.isActive(i.guildId))) return notPremium(i);
    const ch = i.options.getChannel('channel');
    const role = i.options.getRole('role');
    if (!ch && !role) return reply(i, { content: 'Pick a channel, a role, or both. Running it again on the same one stops ignoring it.' });
    const p = await premium.get(i.guildId);
    const lines = [];
    for (const [item, field, label] of [[ch, 'ignoredChannels', (x) => `${x}`], [role, 'ignoredRoles', (x) => `${x}`]]) {
        if (!item) continue;
        const list = [...p[field]];
        if (list.includes(item.id)) {
            list.splice(list.indexOf(item.id), 1);
            lines.push(`No longer ignoring ${label(item)}.`);
        } else {
            if (list.length >= MAX_IGNORES) { lines.push(`You can ignore up to ${MAX_IGNORES}; remove one first.`); continue; }
            list.push(item.id);
            lines.push(`Now ignoring ${label(item)}.`);
        }
        await premium.setField(i.guildId, field, list);
    }
    return reply(i, { content: lines.join('\n'), allowedMentions: { parse: [] } });
}

async function colour(i) {
    if (!(await premium.isActive(i.guildId))) return notPremium(i);
    const value = (i.options.getString('colour') || '').trim();
    if (/^(reset|default|none)$/i.test(value)) {
        await premium.setField(i.guildId, 'color', null);
        return reply(i, { content: 'Log colour reset to the default colours.' });
    }
    const m = value.match(/^#?([0-9a-f]{6})$/i);
    if (!m) return reply(i, { content: 'Use a hex colour like `#FFC861`, or `reset`.' });
    const hex = `#${m[1].toUpperCase()}`;
    await premium.setField(i.guildId, 'color', hex);
    return reply(i, { embeds: [new EmbedBuilder().setColor(parseInt(m[1], 16)).setDescription(`Logs will now use **${hex}**.`)] });
}

async function tamperalerts(i) {
    if (!(await premium.isActive(i.guildId))) return notPremium(i);
    const on = i.options.getBoolean('enabled');
    await premium.setField(i.guildId, 'tamperAlerts', on);
    return reply(i, { content: on
        ? `🚨 Log tamper alerts are **on**. If anyone deletes a Logwarden log, the server owner gets a DM saying who did it, with the full log. Copies of logs are kept for ${premium.COPY_DAYS} days for this.`
        : 'Log tamper alerts are **off**. New logs won\'t be copied, and deleting a log won\'t send an alert.' });
}

const handlers = { status, redeem, channel, ignore, colour, tamperalerts };

module.exports = {
    data: new SlashCommandBuilder()
        .setName('premium')
        .setDescription('Logwarden Premium for this server')
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
        .setDMPermission(false)
        .addSubcommand(s => s.setName('status').setDescription('See this server\'s Premium status and settings'))
        .addSubcommand(s => s.setName('redeem').setDescription(`Redeem a Premium code (${premium.DAYS_PER_CODE} days)`)
            .addStringOption(o => o.setName('code').setDescription('Your code, e.g. LW-XXXX-XXXX-XXXX').setRequired(true).setMaxLength(40)))
        .addSubcommand(s => s.setName('channel').setDescription('Premium: send one kind of log to its own channel')
            .addStringOption(o => o.setName('category').setDescription('Which logs').setRequired(true)
                .addChoices(...Object.keys(premium.CATEGORIES).map(c => ({ name: premium.CATEGORY_NAMES[c], value: c }))))
            .addChannelOption(o => o.setName('channel').setDescription('Leave empty to use the main log channel again')
                .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)))
        .addSubcommand(s => s.setName('ignore').setDescription('Premium: stop (or start again) logging a channel or role')
            .addChannelOption(o => o.setName('channel').setDescription('Channel to ignore (run again to un-ignore)'))
            .addRoleOption(o => o.setName('role').setDescription('Role to ignore (run again to un-ignore)')))
        .addSubcommand(s => s.setName('tamperalerts').setDescription('Premium: DM the owner the full log if someone deletes one')
            .addBooleanOption(o => o.setName('enabled').setDescription('On or off').setRequired(true)))
        .addSubcommand(s => s.setName('colour').setDescription('Premium: set the colour of your logs')
            .addStringOption(o => o.setName('colour').setDescription('Hex colour like #FFC861, or "reset"').setRequired(true).setMaxLength(10))),

    execute: async function (interaction) {
        return handlers[interaction.options.getSubcommand()](interaction);
    },
};
