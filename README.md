<img src="assets/logo.png" width="128" alt="Logwarden logo">

# Logwarden
**Every change in your server, on the record.** An open source Discord logging bot.

> Logwarden is based on [HDR/OpenLoggerBot](https://github.com/HDR/OpenLoggerBot) by HDR, licensed under GPL-3.0.
> This version adds bug fixes (see [Changes in this version](#changes-in-this-version)) and pm2 hosting.

## Add the bot to your server
**[➕ Invite the bot](https://discord.com/oauth2/authorize?client_id=1572432117311340676&scope=bot+applications.commands&permissions=67226784)**

Then run `/setchannel #your-log-channel`. Every event is logged by default; turn off any you don't want with `/config <event> false`.

- [Terms of Service](TOS.md)
- [Privacy Policy](Privacy%20Policy.md)

## External Tools
[.log file viewer (from the original OpenLoggerBot)](https://martinrefseth.com/olb/logview/)

## Installation
### Requirements:
- [NodeJS](https://nodejs.org)
- [A Discord Application](https://discord.com/developers/applications)

### Setup:
1. `git clone https://github.com/tomg12345667/sturdy-waffle.git Logwarden`
2. `cd Logwarden`
3. Copy `config-example.json` to `config.json` and put in your bot `token`
4. `npm install`
5. Start it:
   - with pm2 (recommended, keeps it running): `pm2 start ecosystem.config.js && pm2 save`
   - or directly: `node index.js`

To update later: `git pull && npm install && pm2 restart logwarden`

### ⭐ Premium
Premium is given to servers with codes. Every code gives **30 days** and works once; redeeming another adds 30 days. When Premium ends, the server's Premium settings are kept for next time. Details: [Premium page](https://tomg12345667.github.io/sturdy-waffle/premium.html).

| Server command (Manage Server) | What it does |
|---|---|
| `/premium status` | Premium status, end date and settings |
| `/premium redeem <code>` | Activate or extend Premium |
| `/premium channel <category> [channel]` | Send Messages, Members, Server or Voice logs to their own channel |
| `/premium ignore [channel] [role]` | Stop (or start again) logging a channel or role |
| `/premium colour <#hex or reset>` | Log colour, plus a Premium badge on every log |
| `/premium tamperalerts <on/off>` | If anyone deletes a Logwarden log, DM the server owner who did it and the full log (on by default; keeps 30-day copies of logs) |

| Owner command | What it does |
|---|---|
| `/owner premium create [count] [note]` | Make up to 25 codes like `LW-XXXX-XXXX-XXXX` |
| `/owner premium codes` | Unused and recently redeemed codes |
| `/owner premium revoke <code>` | Delete an unused code |
| `/owner premium give <server> [lifetime] [type]` | Give a server 30 days, or lifetime |
| `/owner premium remove <server> [reason]` | End a server's Premium now |

Premium servers show ⭐ in `/owner servers`, `/owner server` and `/owner stats`.

**Lifetime:** the owner's own server (`ownerGuildId` in `config.json`) always has lifetime Premium and white label, no codes needed. Give lifetime to any other server with `/owner premium give <server> lifetime:True` (add `type:White label` for white label); `/owner premium remove` takes it away again. Codes redeemed on a lifetime server aren't used up.

### 🏷️ White label
Separate from Premium, with its own codes (`WL-XXXX-XXXX-XXXX`), 30 days each. The bot needs **Change Nickname** to rename itself.

| Server command (Manage Server) | What it does |
|---|---|
| `/whitelabel redeem <code>` | Activate or extend white label |
| `/whitelabel profile [name] [avatar] [banner] [bio]` | The bot's name, avatar, banner and About Me in this server |
| `/whitelabel footer <text or reset>` | Footer on every log (default: the server's name and icon) |
| `/whitelabel reset` | Put the bot's normal look back |
| `/whitelabel status` | When it ends |

Owner: `/owner premium create type:White label`, `give … type:White label`, `remove … type:White label`. When white label ends, the bot resets its look in that server and posts a notice.

### Owner dashboard (`/owner`)
Add your own server's ID to `config.json` as `"ownerGuildId"` and restart. The `/owner` command then appears **only in that server** and only answers the bot's owner (the Developer Portal app owner or team members; add more with `"ownerIds": ["id", ...]`). Every reply is private.

Every command that changes a server asks first: **do it & notify the server owner**, **do it without notifying**, or **cancel**. Notices go by DM, or to the server's log channel if the owner's DMs are closed. The first settings change on a server puts it under **maintenance**: its original settings are saved, and `/owner restore` puts them back.

| Command | What it does |
|---|---|
| `/owner stats` | Servers, members, uptime, ping, memory, errors since start |
| `/owner servers [page]` | Every server the bot is in, and which have set up logging |
| `/owner server <server>` | One server's owner, log channel, missing permissions and which events are on |
| `/owner setchannel <server> <channel>` | Set a server's log channel (starts maintenance) |
| `/owner event <server> <event or all> <on>` | Turn events on or off for a server (starts maintenance) |
| `/owner restore <server>` | End maintenance and put the server's saved settings back |
| `/owner leave <server> [reason]` | Make the bot leave a server (deletes its settings) |
| `/owner blacklist add <server or user ID> [type] [reason]` | Block a server, or a user from every server they own; the bot leaves them and auto-leaves if re-added |
| `/owner blacklist remove <id>` / `list` | Undo a block / see every block |
| `/owner errors [clear]` | The bot's recent errors, kept across restarts in `errors.json` |

### Making your own copy public
1. In the [Discord Developer Portal](https://discord.com/developers/applications), on the **Bot** tab, turn on **Public Bot** and all three **Privileged Gateway Intents**.
2. Invite link (replace `YOUR_APP_ID`):
   `https://discord.com/oauth2/authorize?client_id=YOUR_APP_ID&scope=bot+applications.commands&permissions=67226784`
3. Above 100 servers Discord requires verification and intent approval, and links to your Terms of Service and Privacy Policy.

### Changes in this version
- Fixed a crash when a server's settings row is missing (`/setchannel` could create an empty table, so every event crashed the bot).
- `/config` now only accepts the listed event names (it previously put any text typed into the database query).
- Slash command registration no longer wipes other commands on the same bot token (e.g. a modmail bot).
- Added `ecosystem.config.js` for pm2.
- A server's saved settings are deleted when the bot is removed from it.
- `/owner` dashboard for the bot owner (see above).
- ⭐ Premium with redeemable 30-day codes (see above).
- 🏷️ White label with its own codes (see above).
- Fixed the invite-created log, which crashed every time.
- Website with Terms of Service and Privacy Policy in `docs/` (for GitHub Pages).
- Use `clientReady` instead of the deprecated `ready` event.


## Commands
- To get started run `/setchannel <#channel>`
- All events are logged by default, this can be changed via the `/config` command 

**Example Usage:**
- `/config channelCreate false` (This would cause the bot to stop logging channelCreate events)

**Both commands require the manage server permission**

## Permissions
* This section is used to explain why we use certain permissions, Discord seemingly bundles random permissions for no good reason

| Permission           | Purpose                                |
|----------------------|----------------------------------------|
| Manage Server        | Required to log invite usage           |
| View Audit Log       | Required to get data for event logging |
| Read Messages        | Required to view public channels       |
| Send Messages        | Required to post logs                  |
| Embed Links          | Required to embed media                |
| Attach Files         | Required to log bulk deleted messages  |
| Read Message History | Required to read messages              |

## Configuration
- Usage:
    `/config <eventName> <true/false>`
<center>

  | Event | Details                                                         |
  |---------------------|-----------------------------------------------------------------|
  | channelCreate       | Triggered when a channel is created                             |
  | channelDelete       | Triggered when a channel is deleted                             |
  | channelUpdate       | Triggered when a channel is updated                             |
  | guildBanAdd         | Triggered when a user is banned                                 |
  | guildBanRemove      | Triggered when a user is unbanned                               |
  | guildEmojiCreate    | Triggered when an emoji is created                              |
  | guildEmojiDelete    | Triggered when an emoji is deleted                              |
  | guildEmojiUpdate    | Triggered when an emoji is updated                              |
  | guildInviteCreate   | Triggered when an invite is created                             |
  | guildMemberAdd      | Triggered when a member joins                                   |
  | guildMemberRemove   | Triggered when a member leaves                                  |
  | guildMemberOnboarding | Triggered when a member clears onboarding                       |
  | guildMemberUpdate   | Triggered when a member is update                               |
  | guildRoleCreate     | Triggered when a role is created                                |
  | guildRoleDelete     | Triggered when a role is deleted                                |
  | guildRoleUpdate     | Triggered when a role is updated                                |
  | guildStickerCreate  | Triggered when a sticker is created                             |
  | guildStickerDelete  | Not Triggered when a sticker is deleted                         |
  | guildStickerUpdate  | Triggered when a sticker is updated                             |
  | guildUpdate         | Triggered when the guild is updated                             |
  | messageBulkDelete   | Triggered when a bot deleted bulk messages or a user is banned  |
  | messageDelete       | Triggered when a message is deleted                             |
  | messageDeleteAttachments | Triggered when a message that has attachments is deleted        |
  | messageUpdate       | Triggered when a message is updated                             |
  | voiceStateUpdate    | Triggered when a  user joins, leaves or moves in a voice channel |
</center>

## Supported Events
* These are the events we can log

| Event                     | State           |
|---------------------------|-----------------|
| AutoModerationRuleCreate  | Not Implemented |
| AutoModerationRuleDelete  | Not Implemented |
| AutoModerationRuleUpdate  | Not Implemented |
| GuildMemberAdd            | Implemented     |
| GuildMemberRemove         | Implemented     |
| GuildMemberUpdate         | Implemented     |
| GuildRoleCreate           | Implemented     |
| GuildRoleDelete           | Implemented     |
| GuildRoleUpdate           | Implemented     |
| GuildEmojiCreate          | Implemented     |
| GuildEmojiDelete          | Implemented     |
| GuildEmojiUpdate          | Implemented     |
| GuildBanAdd               | Implemented     |
| GuildBanRemove            | Implemented     |
| ChannelCreate             | Implemented     |
| ChannelDelete             | Implemented     |
| ChannelUpdate             | Implemented     |
| ChannelPinsUpdate         | Not Implemented |
| MessageCreate             | Implemented     |
| MessageDelete             | Implemented     |
| MessageUpdate             | Implemented     |
| MessageBulkDelete         | Implemented     |
| VoiceStateUpdate          | Implemented     |
| GuildStickerCreate        | Implemented     |
| GuildStickerDelete        | Implemented     |
| GuildStickerUpdate        | Implemented     |
| GuildScheduledEventCreate | Not Implemented |
| GuildScheduledEventUpdate | Not Implemented |
| GuildScheduledEventDelete | Not Implemented |

## Credits

- [Androz2091](https://github.com/Androz2091/) for his [Invite Tracker](https://github.com/Androz2091/discord-invites-tracker)
- [Zipplet](https://github.com/zipplet) for helping me test OpenLoggerBot
- [JetBrains](https://www.jetbrains.com/?from=DMG-Bot) for providing a non-commercial open source licence to their products
- Inspired by [Logger](https://logger.bot/)
- **Claude AI** Claude assisted by getting the GitHub Pages up and getting the logo created.
