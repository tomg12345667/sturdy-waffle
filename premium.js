// Logwarden Premium: codes, redemption and each server's premium settings.
// Every code gives 30 days. Redeeming while premium is active adds 30 days to the end.
// A server's premium settings (split channels, ignores, colour) are kept after premium ends,
// so they come back if the server redeems again.
const crypto = require('crypto');
const sqlite3 = require('sqlite3');

const DAYS_PER_CODE = 30;
const DAY = 24 * 60 * 60 * 1000;
// Lifetime is stored as an end date far in the future (31 Dec 9999).
const LIFETIME = 253402300799000;
const isLifetime = (ms) => (ms || 0) >= LIFETIME;
// "for life" or "until <date>", ready to drop into a sentence.
const endText = (ms) => (isLifetime(ms) ? '**for life** (lifetime)' : `until <t:${Math.floor(ms / 1000)}:F> (<t:${Math.floor(ms / 1000)}:R>)`);

// The owner's own server (config.json "ownerGuildId") always has lifetime Premium and white label.
function ownerGuildId() {
    try { return String(require('./config.json').ownerGuildId || '') || null; } catch { return null; }
}
const isOwnerServer = (guildId) => !!guildId && guildId === ownerGuildId();
function withOwnerServer(state, guildId, blank) {
    if (!isOwnerServer(guildId)) return state;
    return { ...(state || blank), guildId, expiresAt: LIFETIME, active: true, ownerServer: true };
}
const CATEGORIES = {
    messages: ['messageDelete', 'messageUpdate', 'messageBulkDelete'],
    members: ['guildMemberAdd', 'guildMemberRemove', 'guildMemberUpdate', 'guildBanAdd', 'guildBanRemove'],
    server: ['channelCreate', 'channelDelete', 'channelUpdate', 'guildRoleCreate', 'guildRoleDelete', 'guildRoleUpdate',
        'guildEmojiCreate', 'guildEmojiDelete', 'guildEmojiUpdate', 'guildStickerCreate', 'guildStickerDelete',
        'guildStickerUpdate', 'guildUpdate', 'guildInviteCreate'],
    voice: ['voiceStateUpdate'],
};
const CATEGORY_NAMES = { messages: 'Messages', members: 'Members', server: 'Server', voice: 'Voice' };
const categoryOf = (event) => Object.keys(CATEGORIES).find(c => CATEGORIES[c].includes(event)) || null;

// ---------- database ----------
function openDb() {
    return new sqlite3.Database('./config.db', (err) => { if (err) console.log(err); });
}
function all(sql, params = []) {
    return new Promise((resolve, reject) => {
        const db = openDb();
        db.all(sql, params, (err, rows) => { db.close(); err ? reject(err) : resolve(rows); });
    });
}
function run(sql, params = []) {
    return new Promise((resolve, reject) => {
        const db = openDb();
        db.run(sql, params, function (err) { db.close(); err ? reject(err) : resolve(this.changes); });
    });
}
let ready = null;
function ensureTables() {
    if (!ready) ready = (async () => {
        await run(`CREATE TABLE IF NOT EXISTS _premium (guildId TEXT PRIMARY KEY, expiresAt INTEGER, color TEXT,
            routes TEXT, ignoredChannels TEXT, ignoredRoles TEXT, endNotified INTEGER DEFAULT 0)`);
        await run(`CREATE TABLE IF NOT EXISTS _codes (code TEXT PRIMARY KEY, createdAt INTEGER, note TEXT,
            redeemedBy TEXT, redeemedAt INTEGER)`);
        // Codes made before white labelling existed are Premium codes.
        const cols = await all(`PRAGMA table_info(_codes)`);
        if (!cols.some(c => c.name === 'type')) await run(`ALTER TABLE _codes ADD COLUMN type TEXT DEFAULT 'premium'`);
        const pcols = await all(`PRAGMA table_info(_premium)`);
        if (!pcols.some(c => c.name === 'tamperAlerts')) await run(`ALTER TABLE _premium ADD COLUMN tamperAlerts INTEGER DEFAULT 1`);
        await run(`CREATE TABLE IF NOT EXISTS _logcopies (messageId TEXT PRIMARY KEY, guildId TEXT, channelId TEXT,
            event TEXT, data TEXT, createdAt INTEGER)`);
        await run(`CREATE INDEX IF NOT EXISTS _logcopies_created ON _logcopies (createdAt)`);
        await run(`CREATE TABLE IF NOT EXISTS _whitelabel (guildId TEXT PRIMARY KEY, expiresAt INTEGER, footerText TEXT,
            endNotified INTEGER DEFAULT 0)`);
    })();
    return ready;
}

// ---------- premium state ----------
function parse(row) {
    if (!row) return null;
    const j = (s, d) => { try { return s ? JSON.parse(s) : d; } catch { return d; } };
    return {
        guildId: row.guildId,
        expiresAt: row.expiresAt || 0,
        active: (row.expiresAt || 0) > Date.now(),
        color: row.color || null,
        routes: j(row.routes, {}),
        ignoredChannels: j(row.ignoredChannels, []),
        ignoredRoles: j(row.ignoredRoles, []),
        endNotified: !!row.endNotified,
        tamperAlerts: row.tamperAlerts === undefined || row.tamperAlerts === null ? true : !!row.tamperAlerts,
    };
}
async function get(guildId) {
    await ensureTables();
    const rows = await all(`SELECT * FROM _premium WHERE guildId = ?`, [guildId]);
    return withOwnerServer(parse(rows[0]), guildId, { color: null, routes: {}, ignoredChannels: [], ignoredRoles: [], endNotified: true, tamperAlerts: true });
}
async function isActive(guildId) {
    const p = await get(guildId);
    return !!(p && p.active);
}
async function ensureRow(guildId) {
    await ensureTables();
    await run(`INSERT OR IGNORE INTO _premium (guildId, expiresAt, routes, ignoredChannels, ignoredRoles) VALUES (?, 0, '{}', '[]', '[]')`, [guildId]);
}
// Adds `days` to the end of the server's premium (or from now if it has ended).
async function addDays(guildId, days = DAYS_PER_CODE) {
    await ensureRow(guildId);
    const p = await get(guildId);
    if (isLifetime(p.expiresAt)) return LIFETIME;
    const from = Math.max(Date.now(), p.expiresAt || 0);
    const expiresAt = from + days * DAY;
    await run(`UPDATE _premium SET expiresAt = ?, endNotified = 0 WHERE guildId = ?`, [expiresAt, guildId]);
    return expiresAt;
}
async function setLifetime(guildId) {
    await ensureRow(guildId);
    await run(`UPDATE _premium SET expiresAt = ?, endNotified = 0 WHERE guildId = ?`, [LIFETIME, guildId]);
    return LIFETIME;
}
async function end(guildId) {
    await ensureTables();
    await run(`UPDATE _premium SET expiresAt = ?, endNotified = 1 WHERE guildId = ?`, [Date.now() - 1, guildId]);
}
async function setField(guildId, field, value) {
    if (!['color', 'routes', 'ignoredChannels', 'ignoredRoles', 'tamperAlerts'].includes(field)) throw new Error('bad field');
    await ensureRow(guildId);
    const stored = typeof value === 'boolean' ? (value ? 1 : 0) : typeof value === 'string' || value === null ? value : JSON.stringify(value);
    await run(`UPDATE _premium SET ${field} = ? WHERE guildId = ?`, [stored, guildId]);
}
async function activeGuildIds() {
    await ensureTables();
    const ids = new Set((await all(`SELECT guildId FROM _premium WHERE expiresAt > ?`, [Date.now()])).map(r => r.guildId));
    if (ownerGuildId()) ids.add(ownerGuildId());
    return ids;
}
async function endedUnnotified() {
    await ensureTables();
    return (await all(`SELECT * FROM _premium WHERE expiresAt > 0 AND expiresAt <= ? AND endNotified = 0`, [Date.now()])).map(parse).filter(p => !isOwnerServer(p.guildId));
}
async function markEndNotified(guildId) {
    await run(`UPDATE _premium SET endNotified = 1 WHERE guildId = ?`, [guildId]);
}

// ---------- log copies (for tamper alerts) ----------
// For Premium servers, a copy of every log the bot posts is kept for this long, so the
// server owner can be sent the full log if someone deletes it.
const COPY_DAYS = 30;
async function saveLogCopy(guildId, event, message) {
    await ensureTables();
    const data = {
        embeds: (message.embeds || []).map(e => (e.toJSON ? e.toJSON() : e.data || e)),
        components: (message.components || []).map(c => (c.toJSON ? c.toJSON() : c)),
        flags: Number(message.flags?.bitfield ?? message.flags ?? 0),
        attachments: [...(message.attachments?.values?.() || [])].map(a => ({ name: a.name, url: a.url, size: a.size })),
    };
    await run(`INSERT OR REPLACE INTO _logcopies (messageId, guildId, channelId, event, data, createdAt) VALUES (?, ?, ?, ?, ?, ?)`,
        [message.id, guildId, message.channelId || message.channel?.id, event, JSON.stringify(data), message.createdTimestamp || Date.now()]);
}
async function takeLogCopy(messageId) {
    await ensureTables();
    const row = (await all(`SELECT * FROM _logcopies WHERE messageId = ?`, [messageId]))[0];
    if (!row) return null;
    await run(`DELETE FROM _logcopies WHERE messageId = ?`, [messageId]);
    return { ...row, data: JSON.parse(row.data) };
}
async function pruneLogCopies() {
    await ensureTables();
    return run(`DELETE FROM _logcopies WHERE createdAt < ?`, [Date.now() - COPY_DAYS * DAY]);
}
async function forgetLogCopies(guildId) {
    await ensureTables();
    return run(`DELETE FROM _logcopies WHERE guildId = ?`, [guildId]);
}

// ---------- white label ----------
// White labelling is separate from Premium and has its own codes (WL-...). Each code gives
// 30 days. While active, the server can give the bot its own name, avatar, banner and bio
// there, and its logs show the server's branding instead of Logwarden's.
function parseWl(row) {
    if (!row) return null;
    return {
        guildId: row.guildId,
        expiresAt: row.expiresAt || 0,
        active: (row.expiresAt || 0) > Date.now(),
        footerText: row.footerText || null,
        endNotified: !!row.endNotified,
    };
}
async function wlGet(guildId) {
    await ensureTables();
    return withOwnerServer(parseWl((await all(`SELECT * FROM _whitelabel WHERE guildId = ?`, [guildId]))[0]), guildId, { footerText: null, endNotified: true });
}
async function wlIsActive(guildId) {
    const w = await wlGet(guildId);
    return !!(w && w.active);
}
async function wlAddDays(guildId, days = DAYS_PER_CODE) {
    await ensureTables();
    await run(`INSERT OR IGNORE INTO _whitelabel (guildId, expiresAt) VALUES (?, 0)`, [guildId]);
    const w = await wlGet(guildId);
    if (isLifetime(w.expiresAt)) return LIFETIME;
    const expiresAt = Math.max(Date.now(), w.expiresAt || 0) + days * DAY;
    await run(`UPDATE _whitelabel SET expiresAt = ?, endNotified = 0 WHERE guildId = ?`, [expiresAt, guildId]);
    return expiresAt;
}
async function wlSetLifetime(guildId) {
    await ensureTables();
    await run(`INSERT OR IGNORE INTO _whitelabel (guildId, expiresAt) VALUES (?, 0)`, [guildId]);
    await run(`UPDATE _whitelabel SET expiresAt = ?, endNotified = 0 WHERE guildId = ?`, [LIFETIME, guildId]);
    return LIFETIME;
}
async function wlEnd(guildId) {
    await ensureTables();
    await run(`UPDATE _whitelabel SET expiresAt = ?, endNotified = 1 WHERE guildId = ?`, [Date.now() - 1, guildId]);
}
async function wlSetFooter(guildId, text) {
    await ensureTables();
    await run(`INSERT OR IGNORE INTO _whitelabel (guildId, expiresAt) VALUES (?, 0)`, [guildId]);
    await run(`UPDATE _whitelabel SET footerText = ? WHERE guildId = ?`, [text || null, guildId]);
}
async function wlActiveIds() {
    await ensureTables();
    const ids = new Set((await all(`SELECT guildId FROM _whitelabel WHERE expiresAt > ?`, [Date.now()])).map(r => r.guildId));
    if (ownerGuildId()) ids.add(ownerGuildId());
    return ids;
}
async function wlEndedUnnotified() {
    await ensureTables();
    return (await all(`SELECT * FROM _whitelabel WHERE expiresAt > 0 AND expiresAt <= ? AND endNotified = 0`, [Date.now()])).map(parseWl).filter(w => !isOwnerServer(w.guildId));
}
async function wlMarkEndNotified(guildId) {
    await run(`UPDATE _whitelabel SET endNotified = 1 WHERE guildId = ?`, [guildId]);
}

// ---------- codes ----------
// Premium codes look like LW-XXXX-XXXX-XXXX, white label codes like WL-XXXX-XXXX-XXXX.
const TYPES = { premium: { prefix: 'LW', name: 'Premium' }, whitelabel: { prefix: 'WL', name: 'White label' } };
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O/1/I
function newCode(type) {
    const bytes = crypto.randomBytes(12);
    const chars = [...bytes].map(b => ALPHABET[b % ALPHABET.length]).join('');
    return `${TYPES[type].prefix}-${chars.slice(0, 4)}-${chars.slice(4, 8)}-${chars.slice(8, 12)}`;
}
// Accepts any case, with or without dashes/spaces. Returns the stored form, or null.
function canonical(code) {
    const n = String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    const m = n.match(/^(LW|WL)([A-Z0-9]{12})$/);
    if (!m) return null;
    return `${m[1]}-${m[2].slice(0, 4)}-${m[2].slice(4, 8)}-${m[2].slice(8, 12)}`;
}
const typeOfCode = (c) => (c && c.startsWith('WL-') ? 'whitelabel' : 'premium');

async function createCodes(count, note, type = 'premium') {
    await ensureTables();
    const codes = [];
    while (codes.length < count) {
        const code = newCode(type);
        try {
            await run(`INSERT INTO _codes (code, createdAt, note, type) VALUES (?, ?, ?, ?)`, [code, Date.now(), note || null, type]);
            codes.push(code);
        } catch { /* duplicate, try again */ }
    }
    return codes;
}
async function listCodes() {
    await ensureTables();
    return (await all(`SELECT * FROM _codes ORDER BY (redeemedBy IS NOT NULL), createdAt DESC`))
        .map(r => ({ ...r, type: r.type || typeOfCode(r.code) }));
}
async function revokeCode(code) {
    await ensureTables();
    const c = canonical(code);
    if (!c) return 0;
    return run(`DELETE FROM _codes WHERE code = ? AND redeemedBy IS NULL`, [c]);
}
// Returns { ok, expiresAt } or { ok: false, reason: 'invalid' | 'used' | 'wrongType', type }.
async function redeem(code, guildId, type = 'premium') {
    await ensureTables();
    const c = canonical(code);
    if (!c) return { ok: false, reason: 'invalid' };
    const rows = await all(`SELECT * FROM _codes WHERE code = ?`, [c]);
    if (!rows[0]) return { ok: false, reason: 'invalid' };
    const codeType = rows[0].type || typeOfCode(c);
    if (codeType !== type) return { ok: false, reason: 'wrongType', type: codeType };
    const state = type === 'whitelabel' ? await wlGet(guildId) : await get(guildId);
    if (state && isLifetime(state.expiresAt)) return { ok: false, reason: 'lifetime' };
    // Claim the code atomically so it can only ever be used once.
    const claimed = await run(`UPDATE _codes SET redeemedBy = ?, redeemedAt = ? WHERE code = ? AND redeemedBy IS NULL`, [guildId, Date.now(), c]);
    if (!claimed) return { ok: false, reason: 'used' };
    return { ok: true, expiresAt: type === 'whitelabel' ? await wlAddDays(guildId) : await addDays(guildId) };
}

module.exports = {
    COPY_DAYS, saveLogCopy, takeLogCopy, pruneLogCopies, forgetLogCopies,
    LIFETIME, isLifetime, endText, isOwnerServer, setLifetime, wlSetLifetime,
    DAYS_PER_CODE, CATEGORIES, CATEGORY_NAMES, categoryOf, TYPES,
    wlGet, wlIsActive, wlAddDays, wlEnd, wlSetFooter, wlActiveIds, wlEndedUnnotified, wlMarkEndNotified,
    get, isActive, addDays, end, setField, activeGuildIds, endedUnnotified, markEndNotified,
    createCodes, listCodes, revokeCode, redeem,
};
