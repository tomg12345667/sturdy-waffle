// Logwarden Premium: codes, redemption and each server's premium settings.
// Every code gives 30 days. Redeeming while premium is active adds 30 days to the end.
// A server's premium settings (split channels, ignores, colour) are kept after premium ends,
// so they come back if the server redeems again.
const crypto = require('crypto');
const sqlite3 = require('sqlite3');

const DAYS_PER_CODE = 30;
const DAY = 24 * 60 * 60 * 1000;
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
    };
}
async function get(guildId) {
    await ensureTables();
    const rows = await all(`SELECT * FROM _premium WHERE guildId = ?`, [guildId]);
    return parse(rows[0]);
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
    const from = Math.max(Date.now(), p.expiresAt || 0);
    const expiresAt = from + days * DAY;
    await run(`UPDATE _premium SET expiresAt = ?, endNotified = 0 WHERE guildId = ?`, [expiresAt, guildId]);
    return expiresAt;
}
async function end(guildId) {
    await ensureTables();
    await run(`UPDATE _premium SET expiresAt = ?, endNotified = 1 WHERE guildId = ?`, [Date.now() - 1, guildId]);
}
async function setField(guildId, field, value) {
    if (!['color', 'routes', 'ignoredChannels', 'ignoredRoles'].includes(field)) throw new Error('bad field');
    await ensureRow(guildId);
    await run(`UPDATE _premium SET ${field} = ? WHERE guildId = ?`, [typeof value === 'string' || value === null ? value : JSON.stringify(value), guildId]);
}
async function activeGuildIds() {
    await ensureTables();
    return new Set((await all(`SELECT guildId FROM _premium WHERE expiresAt > ?`, [Date.now()])).map(r => r.guildId));
}
async function endedUnnotified() {
    await ensureTables();
    return (await all(`SELECT * FROM _premium WHERE expiresAt > 0 AND expiresAt <= ? AND endNotified = 0`, [Date.now()])).map(parse);
}
async function markEndNotified(guildId) {
    await run(`UPDATE _premium SET endNotified = 1 WHERE guildId = ?`, [guildId]);
}

// ---------- codes ----------
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O/1/I
function newCode() {
    const bytes = crypto.randomBytes(12);
    const chars = [...bytes].map(b => ALPHABET[b % ALPHABET.length]).join('');
    return `LW-${chars.slice(0, 4)}-${chars.slice(4, 8)}-${chars.slice(8, 12)}`;
}
const normalise = (code) => String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/^LW/, '');
const pretty = (n) => `LW-${n.slice(0, 4)}-${n.slice(4, 8)}-${n.slice(8, 12)}`;

async function createCodes(count, note) {
    await ensureTables();
    const codes = [];
    while (codes.length < count) {
        const code = newCode();
        try {
            await run(`INSERT INTO _codes (code, createdAt, note) VALUES (?, ?, ?)`, [code, Date.now(), note || null]);
            codes.push(code);
        } catch { /* duplicate, try again */ }
    }
    return codes;
}
async function listCodes() {
    await ensureTables();
    return all(`SELECT * FROM _codes ORDER BY (redeemedBy IS NOT NULL), createdAt DESC`);
}
async function revokeCode(code) {
    await ensureTables();
    const n = normalise(code);
    if (n.length !== 12) return 0;
    return run(`DELETE FROM _codes WHERE code = ? AND redeemedBy IS NULL`, [pretty(n)]);
}
// Returns { ok, expiresAt } or { ok: false, reason }.
async function redeem(code, guildId) {
    await ensureTables();
    const n = normalise(code);
    if (n.length !== 12) return { ok: false, reason: 'invalid' };
    const c = pretty(n);
    // Claim the code atomically so it can only ever be used once.
    const claimed = await run(`UPDATE _codes SET redeemedBy = ?, redeemedAt = ? WHERE code = ? AND redeemedBy IS NULL`, [guildId, Date.now(), c]);
    if (!claimed) {
        const rows = await all(`SELECT redeemedBy FROM _codes WHERE code = ?`, [c]);
        return { ok: false, reason: rows[0] ? 'used' : 'invalid' };
    }
    return { ok: true, expiresAt: await addDays(guildId) };
}

module.exports = {
    DAYS_PER_CODE, CATEGORIES, CATEGORY_NAMES, categoryOf,
    get, isActive, addDays, end, setField, activeGuildIds, endedUnnotified, markEndNotified,
    createCodes, listCodes, revokeCode, redeem,
};
