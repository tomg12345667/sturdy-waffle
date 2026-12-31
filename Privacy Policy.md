# Privacy Policy

Last updated: December 30, 2026

## 1. What the bot stores

For each server that sets it up, Logwarden saves:

- the server's ID
- the ID of the channel chosen with `/setchannel`
- which events are turned on or off with `/config`

Two other things may be saved by the bot's owner:

- **Maintenance copies:** before the owner changes a server's Logwarden settings during maintenance, a copy of that server's settings (the same three items above) is kept so they can be restored. It is deleted once restored, or when the bot leaves the server.
- **Blacklist:** if a server or user is blocked from using the bot, their server or user ID, the date, and the reason given are kept so the block keeps working.

For servers that use [Premium](premium.html), the bot also saves:

- when the server's Premium ends
- the IDs of the channels chosen for each kind of log, and of the channels and roles chosen to be ignored
- the chosen log colour
- for each Premium or white label code: when it was made, any note the owner added, and which server redeemed it and when

For servers that use white label, the bot also saves when it ends and any custom log footer text. Avatars, banners, names and About Me text set with `/whitelabel profile` are sent to Discord as the bot's profile in that server and are not saved by the bot.

**Log copies (Premium log tamper alerts):** for Premium servers with log tamper alerts turned on, the bot keeps a copy of each log it posts in that server for 30 days. A copy holds exactly what the log showed, which can include the text of deleted or edited messages, names, and links to attached files. It is used only to send the server owner the full log if someone deletes it, and is then removed. Copies older than 30 days are deleted automatically, and turning off `/premium tamperalerts` stops new copies being made.

That is all the bot saves to disk. Apart from Premium log copies, it does not keep a database of messages, members or activity.

## 2. What the bot processes

To post logs, the bot receives events from Discord, such as messages, edits, deletions, member joins and leaves, role and channel changes, voice activity and audit log entries. Discord.js keeps recent messages in memory for a short time so that the bot can show what a message said before it was edited or deleted. This memory is cleared when the bot restarts and is never written to disk.

The logs themselves are posted in the log channel of your own server. Once posted, they are stored by Discord as normal messages and are controlled by that server's staff, not by us.

## 3. Sharing

We do not sell or share any data. Data is only sent to Discord, as needed to post logs. When a Premium log is deleted, its copy is sent by Discord DM to that server's owner (or, if their DMs are closed, posted in the server's log channel).

## 4. Deleting data

When the bot is removed from a server, that server's saved settings, any maintenance copy and any Premium log copies are deleted automatically. Premium settings are kept so they come back if the bot is added again; to have them deleted, contact us below. Blacklist entries are kept until the owner removes them; to ask about one, contact us below. Logs already posted in your server can be deleted by your server's staff like any other message.

## 5. Third parties

The bot runs on Discord, and your use of Discord is covered by [Discord's Privacy Policy](https://discord.com/privacy).

## 6. Changes

We may update this policy. The date at the top shows the latest version.

## 7. Contact

Questions or deletion requests? Open an issue on [GitHub](https://github.com/tomg12345667/sturdy-waffle/issues).
