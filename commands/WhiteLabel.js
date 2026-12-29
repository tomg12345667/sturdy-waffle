const { SlashCommandBuilder, PermissionFlagsBits, MessageFlags, EmbedBuilder, Routes } = require('discord.js');
const premium = require('../premium');

const PREMIUM_PAGE = 'https://tomg12345667.github.io/sturdy-waffle/premium.html#white-label';
const COLOR = 0xFFC861;
const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'];
const MAX_IMAGE = 8 * 1024 * 1024;
const reply = (i, payload) => i.reply({ ...payload, flags: MessageFlags.Ephemeral });
const ts = (ms, style = 'R') => `<t:${Math.floor(ms / 1000)}:${style}>`;

// Same guard as /premium: 5 wrong codes per server per 10 minutes.
const failures = new Map();
function tooManyFailures(guildId) {
    const now = Date.now();
    const list = (failures.get(guildId) || []).filter(t => now - t < 10 * 60 * 1000);
    failures.set(guildId, list);
    return list.length >= 5;
}

const notActive = (i) => reply(i, {
    content: `🏷️ That needs **Logwarden White Label**. If you have a white label code (\`WL-...\`), use \`/whitelabel redeem\`. [Learn more](${PREMIUM_PAGE})`,
});

async function toDataUri(attachment) {
    if (!IMAGE_TYPES.includes((attachment.contentType || '').split(';')[0])) throw new Error('type');
    if (attachment.size > MAX_IMAGE) throw new Error('size');
    const res = await fetch(attachment.url);
    if (!res.ok) throw new Error('download');
    const buf = Buffer.from(await res.arrayBuffer());
    return `data:${attachment.contentType.split(';')[0]};base64,${buf.toString('base64')}`;
}

// Changes the bot's own profile in one server. Fields set to null go back to the normal bot profile.
async function setProfile(guild, body) {
    return guild.client.rest.patch(Routes.guildMember(guild.id, '@me'), { body });
}
async function resetProfile(guild) {
    const body = { avatar: null, banner: null, bio: null };
    if (guild.members.me?.permissions.has(PermissionFlagsBits.ChangeNickname)) body.nick = null;
    return setProfile(guild, body);
}

async function status(i) {
    const w = await premium.wlGet(i.guildId);
    const embed = new EmbedBuilder().setColor(COLOR).setTitle('🏷️ Logwarden White Label');
    if (!w || !w.active) {
        embed.setDescription((w?.expiresAt ? `White label ended ${ts(w.expiresAt)}.\n\n` : 'This server isn\'t white-labelled.\n\n') +
            `**White label lets you:**\n• Give the bot your own name, avatar, banner and About Me in this server\n• Show your server's name and icon on every log instead of Logwarden's\n\n` +
            `Have a code (\`WL-...\`)? Use \`/whitelabel redeem\`. Each code gives ${premium.DAYS_PER_CODE} days. [Learn more](${PREMIUM_PAGE})`);
        return reply(i, { embeds: [embed] });
    }
    const me = i.guild.members.me;
    embed.setDescription(premium.isLifetime(w.expiresAt) ? `Active **for life**${w.ownerServer ? ' (this is the Logwarden owner\'s server)' : ''}. No codes needed.` : `Active ${premium.endText(w.expiresAt)}. Redeem another white label code to add ${premium.DAYS_PER_CODE} days.`)
        .addFields(
            { name: 'Bot name here (`/whitelabel profile`)', value: me?.nickname || 'not set', inline: true },
            { name: 'Log footer (`/whitelabel footer`)', value: w.footerText || `${i.guild.name} (server name)`, inline: true },
        );
    const avatar = me?.avatarURL?.();
    if (avatar) embed.setThumbnail(avatar);
    return reply(i, { embeds: [embed] });
}

async function redeem(i) {
    if (tooManyFailures(i.guildId)) return reply(i, { content: 'Too many wrong codes. Try again in a few minutes.' });
    const res = await premium.redeem(i.options.getString('code'), i.guildId, 'whitelabel');
    if (!res.ok) {
        if (res.reason === 'wrongType') return reply(i, { content: 'That\'s a **Premium** code. Redeem it with `/premium redeem`.' });
        if (res.reason === 'lifetime') return reply(i, { content: 'This server already has **lifetime** white label, so your code wasn\'t used. Keep it for another server.' });
        failures.get(i.guildId).push(Date.now());
        return reply(i, { content: res.reason === 'used' ? 'That code has already been used.' : 'That code isn\'t valid. Check it and try again.' });
    }
    console.log(`White label code redeemed in ${i.guildId} by ${i.user.id}`);
    return reply(i, {
        embeds: [new EmbedBuilder().setColor(COLOR).setTitle('🏷️ White label activated')
            .setDescription(`**${i.guild.name}** is white-labelled ${premium.endText(res.expiresAt)}. Logs now show your server's name and icon.\n\n` +
                `Give the bot your own look with \`/whitelabel profile\`, and change the log footer with \`/whitelabel footer\`.`)],
    });
}

async function profile(i) {
    if (!(await premium.wlIsActive(i.guildId))) return notActive(i);
    const name = i.options.getString('name');
    const avatar = i.options.getAttachment('avatar');
    const banner = i.options.getAttachment('banner');
    const bio = i.options.getString('bio');
    if (!name && !avatar && !banner && bio === null) return reply(i, { content: 'Give at least one of: name, avatar, banner, bio.' });

    await i.deferReply({ flags: MessageFlags.Ephemeral });
    const body = {};
    const notes = [];
    if (name) {
        if (i.guild.members.me?.permissions.has(PermissionFlagsBits.ChangeNickname)) body.nick = name;
        else notes.push('⚠️ Name not changed: give the bot the **Change Nickname** permission, then try again.');
    }
    if (bio !== null) body.bio = bio;
    for (const [key, att] of [['avatar', avatar], ['banner', banner]]) {
        if (!att) continue;
        try { body[key] = await toDataUri(att); } catch (e) {
            notes.push(e.message === 'size' ? `⚠️ ${key} is too big (max 8 MB).`
                : e.message === 'type' ? `⚠️ ${key} must be a PNG, JPG, GIF or WebP image.`
                    : `⚠️ Couldn't download the ${key}; try again.`);
        }
    }
    if (!Object.keys(body).length) return i.editReply({ content: notes.join('\n') });
    try {
        await setProfile(i.guild, body);
    } catch (e) {
        console.log(e);
        return i.editReply({ content: `Discord didn't accept that change: ${e.message || 'unknown error'}.\n${notes.join('\n')}` });
    }
    const changed = Object.keys(body).map(k => ({ nick: 'name', avatar: 'avatar', banner: 'banner', bio: 'About Me' }[k])).join(', ');
    return i.editReply({ content: `✅ Updated the bot's ${changed} in this server.${notes.length ? '\n' + notes.join('\n') : ''}` });
}

async function footer(i) {
    if (!(await premium.wlIsActive(i.guildId))) return notActive(i);
    const text = (i.options.getString('text') || '').trim();
    if (/^(reset|default|none)$/i.test(text)) {
        await premium.wlSetFooter(i.guildId, null);
        return reply(i, { content: `Log footer reset to your server name (**${i.guild.name}**).` });
    }
    await premium.wlSetFooter(i.guildId, text);
    return reply(i, { content: `Logs now say **${text}** in the footer, with your server icon.` });
}

async function reset(i) {
    if (!(await premium.wlIsActive(i.guildId))) return notActive(i);
    await i.deferReply({ flags: MessageFlags.Ephemeral });
    await premium.wlSetFooter(i.guildId, null);
    try { await resetProfile(i.guild); } catch (e) { console.log(e); }
    return i.editReply({ content: 'Bot name, avatar, banner, About Me and log footer are back to normal here. White label is still active, so you can set them again any time.' });
}

const handlers = { status, redeem, profile, footer, reset };

module.exports = {
    resetProfile,
    data: new SlashCommandBuilder()
        .setName('whitelabel')
        .setDescription('Put your own branding on Logwarden in this server')
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
        .setDMPermission(false)
        .addSubcommand(s => s.setName('status').setDescription('See this server\'s white label status'))
        .addSubcommand(s => s.setName('redeem').setDescription(`Redeem a white label code (${premium.DAYS_PER_CODE} days)`)
            .addStringOption(o => o.setName('code').setDescription('Your code, e.g. WL-XXXX-XXXX-XXXX').setRequired(true).setMaxLength(40)))
        .addSubcommand(s => s.setName('profile').setDescription('Give the bot its own name, avatar, banner or About Me here')
            .addStringOption(o => o.setName('name').setDescription('Bot name in this server').setMaxLength(32))
            .addAttachmentOption(o => o.setName('avatar').setDescription('Avatar image (PNG, JPG, GIF or WebP, max 8 MB)'))
            .addAttachmentOption(o => o.setName('banner').setDescription('Profile banner image (max 8 MB)'))
            .addStringOption(o => o.setName('bio').setDescription('About Me text').setMaxLength(190)))
        .addSubcommand(s => s.setName('footer').setDescription('Text shown at the bottom of every log')
            .addStringOption(o => o.setName('text').setDescription('Footer text, or "reset" for your server name').setRequired(true).setMaxLength(100)))
        .addSubcommand(s => s.setName('reset').setDescription('Put the bot\'s look and log footer back to normal here')),

    execute: async function (interaction) {
        return handlers[interaction.options.getSubcommand()](interaction);
    },
};
