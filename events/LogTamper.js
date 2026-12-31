// Premium: log tamper alerts.
// When someone deletes one of Logwarden's own log messages in a Premium server, the server
// owner gets a DM saying who deleted it, followed by the full log exactly as it was posted.
//
// Uses the raw gateway events so deletes are caught even for messages that aren't in the
// bot's memory (e.g. after a restart). Only logs with a saved copy (Premium) are reported.
const { Events, EmbedBuilder, AuditLogEvent, AttachmentBuilder, MessageFlags } = require('discord.js');
const { client } = require('../constants');
const premium = require('../premium');
const { eventState } = require('../commonFunctions');

const BATCH_MS = 3000;          // group deletes that happen close together (e.g. a purge)
const MAX_COPIES = 10;          // send at most this many full logs as messages; the rest go in a file
const MAX_FILE = 8 * 1024 * 1024;
const ALERT_COLOR = 0xED4245;
const V2 = MessageFlags.IsComponentsV2;

const pending = new Map();      // guildId -> { channelIds: Set, items: [], bulk: boolean, timer }
const seenCounts = new Map();   // audit log entry id -> last seen count

client.on(Events.Raw, (packet) => {
    if (packet.t === 'MESSAGE_DELETE') queue(packet.d.guild_id, packet.d.channel_id, [packet.d.id], false).catch(console.error);
    else if (packet.t === 'MESSAGE_DELETE_BULK') queue(packet.d.guild_id, packet.d.channel_id, packet.d.ids, true).catch(console.error);
});

async function queue(guildId, channelId, ids, bulk) {
    if (!guildId) return;
    const items = [];
    for (const id of ids) {
        const copy = await premium.takeLogCopy(id);
        if (copy) items.push(copy);
    }
    if (!items.length) return;
    let batch = pending.get(guildId);
    if (!batch) {
        batch = { channelIds: new Set(), items: [], bulk: false, timer: null };
        pending.set(guildId, batch);
        batch.timer = setTimeout(() => { pending.delete(guildId); flush(guildId, batch).catch(console.error); }, BATCH_MS);
    }
    batch.channelIds.add(channelId);
    batch.items.push(...items);
    batch.bulk = batch.bulk || bulk;
}

// Works out who deleted the logs from the audit log. Discord groups repeat deletes by the same
// person in the same channel into one entry and raises its count, so we watch the counts.
async function findDeleter(guild, batch) {
    const now = Date.now();
    const recent = (e, ms) => now - e.createdTimestamp < ms;
    try {
        if (batch.bulk) {
            const logs = await guild.fetchAuditLogs({ type: AuditLogEvent.MessageBulkDelete, limit: 5 });
            const e = logs.entries.find(x => batch.channelIds.has(x.targetId) && recent(x, 60_000));
            if (e) return e.executor || (await client.users.fetch(e.executorId).catch(() => null));
        }
        const logs = await guild.fetchAuditLogs({ type: AuditLogEvent.MessageDelete, limit: 10 });
        let found = null;
        for (const e of logs.entries.values()) {
            const count = e.extra?.count ?? 1;
            const prev = seenCounts.get(e.id);
            seenCounts.set(e.id, count);
            if (found) continue;
            const aboutUs = e.targetId === client.user.id && batch.channelIds.has(e.extra?.channel?.id);
            if (!aboutUs) continue;
            if ((prev !== undefined && count > prev) || (prev === undefined && recent(e, 5 * 60_000))) {
                found = e.executor || (await client.users.fetch(e.executorId).catch(() => null));
            }
        }
        if (seenCounts.size > 5000) seenCounts.clear();
        return found;
    } catch (e) {
        console.log(e);
        return null;
    }
}

// Plain-text version of a log, for the transcript file.
function renderText(data) {
    const out = [];
    for (const e of data.embeds || []) {
        if (e.author?.name) out.push(e.author.name);
        if (e.title) out.push(e.title);
        if (e.description) out.push(e.description);
        for (const f of e.fields || []) out.push(`${f.name}: ${f.value}`);
        if (e.footer?.text) out.push(`-- ${e.footer.text}`);
    }
    const walk = (c) => {
        if (!c) return;
        if (c.type === 10 && c.content) out.push(c.content);
        (c.components || []).forEach(walk);
        if (c.accessory) walk(c.accessory);
    };
    (data.components || []).forEach(walk);
    for (const a of data.attachments || []) out.push(`[file] ${a.name} (${a.url})`);
    return out.join('\n');
}

async function downloadFiles(data) {
    const files = [], missing = [];
    for (const a of data.attachments || []) {
        try {
            if (a.size > MAX_FILE) throw new Error('too big');
            const res = await fetch(a.url, { signal: AbortSignal.timeout(10_000) });
            if (!res.ok) throw new Error(String(res.status));
            files.push(new AttachmentBuilder(Buffer.from(await res.arrayBuffer()), { name: a.name }));
        } catch { missing.push(a.name); }
    }
    return { files, missing };
}

// Sends one log exactly as it was posted. Falls back to plain text if Discord won't take it.
async function sendCopy(target, item) {
    const { data } = item;
    const { files, missing } = await downloadFiles(data);
    const note = missing.length ? `\n-# Couldn't recover: ${missing.join(', ')}` : '';
    try {
        if ((data.flags & V2) === V2) {
            await target.send({ components: data.components, flags: V2, files, allowedMentions: { parse: [] } });
            if (note) await target.send({ content: note.trim(), allowedMentions: { parse: [] } });
        } else {
            await target.send({ content: `-# Log posted <t:${Math.floor(item.createdAt / 1000)}:F>${note}`, embeds: data.embeds, files, allowedMentions: { parse: [] } });
        }
    } catch {
        const text = renderText(data).slice(0, 1800);
        await target.send({ content: `-# Log posted <t:${Math.floor(item.createdAt / 1000)}:F>\n\`\`\`\n${text.replace(/```/g, "'''")}\n\`\`\`${note}`, files, allowedMentions: { parse: [] } });
    }
}

async function flush(guildId, batch) {
    const guild = client.guilds.cache.get(guildId);
    if (!guild) return;
    const p = await premium.get(guildId);
    if (!p || !p.active || !p.tamperAlerts) return;
    await new Promise(r => setTimeout(r, 1500)); // give the audit log a moment to catch up
    const deleter = await findDeleter(guild, batch);
    if (deleter && deleter.id === guild.ownerId) return; // the owner deleted it themselves

    const n = batch.items.length;
    const channels = [...batch.channelIds].map(id => `<#${id}>`).join(', ');
    const alert = new EmbedBuilder().setColor(ALERT_COLOR)
        .setTitle(n === 1 ? '🚨 A Logwarden log was deleted' : `🚨 ${n} Logwarden logs were deleted`)
        .setDescription(`In **${guild.name}**, ${channels}.\n\n` +
            `**Deleted by:** ${deleter ? `${deleter} (${deleter.tag ?? deleter.username}, \`${deleter.id}\`)` : 'Couldn\'t tell from the audit log'}\n` +
            `**When:** <t:${Math.floor(Date.now() / 1000)}:F>\n\n` +
            (n <= MAX_COPIES ? `The full log${n === 1 ? ' is' : 's are'} below.` : `The first ${MAX_COPIES} are below, and all ${n} are in the attached file.`))
        .setFooter({ text: 'Logwarden Premium · log tamper alert · turn off with /premium tamperalerts' })
        .setTimestamp();
    const transcript = n > MAX_COPIES ? [new AttachmentBuilder(Buffer.from(batch.items
        .sort((a, b) => a.createdAt - b.createdAt)
        .map(it => `===== ${new Date(it.createdAt).toISOString()} · ${it.event} =====\n${renderText(it.data)}`).join('\n\n')), { name: `deleted-logs-${guild.id}.txt` })] : [];

    // Try the owner's DMs first; if they're closed, post it in the main log channel instead.
    let target = null;
    try {
        const owner = await client.users.fetch(guild.ownerId);
        target = await owner.createDM();
        await target.send({ embeds: [alert], files: transcript });
    } catch {
        target = null;
        try {
            const ch = guild.channels.cache.get(await eventState(guild.id, 'logChannel'));
            if (ch) {
                target = ch;
                alert.setTitle(`${alert.data.title} (restored here: owner's DMs are closed)`);
                await ch.send({ content: `<@${guild.ownerId}>`, embeds: [alert], files: transcript, allowedMentions: { users: [guild.ownerId] } });
            }
        } catch (e) { e.guild = guild; console.log(e); target = null; }
    }
    if (!target) return;
    for (const item of batch.items.slice(0, MAX_COPIES)) {
        try { await sendCopy(target, item); } catch (e) { e.guild = guild; console.log(e); }
    }
    console.log(`Tamper alert in ${guild.id}: ${n} log(s) deleted by ${deleter?.id || 'unknown'}`);
}

module.exports = { _test: { queue, flush, findDeleter, renderText, pending, seenCounts } };
