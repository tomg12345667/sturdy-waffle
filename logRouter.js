// Every log the bot posts goes through sendLog, which applies a server's Premium settings:
// ignored channels/roles, a separate channel per log category, and a custom colour + badge.
const { EmbedBuilder, ContainerBuilder, TextDisplayBuilder, SeparatorBuilder } = require('discord.js');
const { eventState } = require('./commonFunctions');
const premium = require('./premium');

const BADGE = '⭐ Logwarden Premium';

function isIgnored(p, guild, ctx) {
    const channelIds = [ctx.channelId, ctx.channel?.parentId, ctx.channel?.id].filter(Boolean);
    if (channelIds.some(id => p.ignoredChannels.includes(id))) return true;
    const members = [ctx.member, ...(ctx.members || [])].filter(Boolean);
    for (const userId of [ctx.userId, ...(ctx.userIds || [])].filter(Boolean)) {
        const m = guild.members.cache.get(userId);
        if (m) members.push(m);
    }
    return members.some(m => [...(m.roles?.cache?.keys() || [])].some(id => p.ignoredRoles.includes(id)));
}

function applyStyle(payload, p) {
    const color = p.color ? parseInt(p.color.replace('#', ''), 16) : null;
    if (payload.embeds) {
        payload.embeds = payload.embeds.map(e => {
            const embed = e instanceof EmbedBuilder ? e : EmbedBuilder.from(e);
            if (color !== null) embed.setColor(color);
            const footer = embed.data.footer;
            embed.setFooter({ text: footer?.text ? `${footer.text} · ${BADGE}` : BADGE, iconURL: footer?.icon_url });
            return embed;
        });
    }
    if (payload.components) {
        for (const c of payload.components) {
            if (!(c instanceof ContainerBuilder)) continue;
            if (color !== null) c.setAccentColor(color);
            c.addSeparatorComponents(new SeparatorBuilder().setDivider(false));
            c.addTextDisplayComponents(new TextDisplayBuilder().setContent(`-# ${BADGE}`));
        }
    }
    return payload;
}

/**
 * @param guild   the server
 * @param event   the event name, e.g. 'messageDelete'
 * @param payload what to send (embeds / components / files ...)
 * @param ctx     who and where, for ignore rules: { channelId, channel, member, members, userId, userIds }
 * @returns the sent message, or null if nothing was sent
 */
async function sendLog(guild, event, payload, ctx = {}) {
    const mainId = await eventState(guild.id, 'logChannel');
    if (!mainId || mainId === true) return null;
    let channelId = mainId;

    const p = await premium.get(guild.id);
    if (p && p.active) {
        if (isIgnored(p, guild, ctx)) return null;
        const route = p.routes[premium.categoryOf(event)];
        if (route && guild.channels.cache.has(route)) channelId = route;
        payload = applyStyle(payload, p);
    }

    const channel = guild.channels.cache.get(channelId);
    if (!channel) return null;
    return channel.send(payload);
}

module.exports = { sendLog, isIgnored, applyStyle, BADGE };
