# Iron Gates Manager

Iron Gates Manager is the Discord bot for **The 3rd Side**, a Lineage II alliance. It brings
event schedules, epic boss timers, PvP rankings, the alliance roster, and marketplace listings
into Discord. It runs on Node.js, uses discord.js, and reads the same Firebase Realtime Database
as the alliance website.

[Alliance website](https://iron-gates.vercel.app/) ·
[Marketplace](https://iron-gates.vercel.app/alliance/marketplace)

## Commands

| Command | What it does | Access |
| --- | --- | --- |
| `/event` | Shows the next regroup, event, or boss spawn with the time and countdown. It groups simultaneous events and pings @everyone. | Server members who can use slash commands |
| `/alerts mode:all` | Sends automatic reminders about 30 minutes before scheduled events in this channel. | Manage Channels |
| `/alerts mode:prime` | Sends only reminders for events within the configured UTC prime-time window. | Manage Channels |
| `/alerts mode:off` | Disables scheduled event reminders for this server. | Manage Channels |
| `/marketplace subscribe channel:#marketplace` | Sends new marketplace listings to the selected channel. | Manage Channels |
| `/marketplace status` | Shows the active marketplace destination for this server. | Manage Channels |
| `/marketplace unsubscribe` | Disables marketplace notifications for this server. | Manage Channels |
| `/schedule set-channel` | Uses the current text channel for website Schedule screenshots. Each post mentions `@everyone`. | Manage Channels |
| `/schedule disable` | Stops website Schedule screenshots for this server. | Manage Channels |
| `/pvp count:<number>` | Updates your total PvP count and shows the change. Your Discord account must be linked to an Iron Gates member record. | Linked members |
| `/top` | Shows the ten highest PvP scores in Iron Gates. | Server members who can use slash commands |
| `/ally` | Displays the current alliance roster image. | Server members who can use slash commands |
| `/help` | Opens the command guide in a private reply. | Server members who can use slash commands |

## Event alerts and private tests

Both automatic alerts and `/event` use the same event cards. Weekly clan halls follow their UTC
`day` (Sunday = 0) and `time` in `regroups/events`. Optional `location` directions come from
**Admin → Holdings**. A siege appears as **Regroup: Siege Aden** without changing the database key.
Simultaneous events share one card, with directions labeled by hall.

**🔴 (Out prime)** uses the event start time. The window comes from `regroups/prime_time`, then
the legacy `prime_time`, then 07:00–23:00 UTC. The start is inclusive and the end exclusive,
including overnight windows. Prime-only subscriptions skip events outside the window.

**Admin → Bot tests** on the website sends a test event card to the signed-in administrator's
Discord DMs. Select a saved event or **Clan PVP** and set a simulated UTC start within the next year. The test
uses the normal embed builder with a TEST label, disables mentions, and leaves schedules,
subscriptions and live alert delivery untouched. Allow DMs from the bot. No channel setup is required.

Clan PVP tests use the regular embed and a simulated start even on skipped or disabled days and weekends.
They leave the real regroup schedule and automatic reminders unchanged.

The worker watches `users/<Discord ID>/botAlertTest` for ADMIN profiles only. It checks the current
role again before sending, uses the profile key as the only destination and replaces each request
with its delivery status. Pending requests expire after 30 seconds and tests are limited to one
per five seconds per admin per process. Restrict writes to admin profiles in RTDB rules.

## Marketplace feed

Run `/marketplace subscribe` and select a text or announcement channel. Each server can choose
one destination independently of its event alerts. The bot needs **View Channel**, **Send Messages**,
and **Embed Links** in that channel.

If Discord reports **Missing Access (`50001`)**, open **Edit Channel → Permissions** and check those
permissions for the bot's role. For a channel synced to a category, check the category permissions too.
Run `/marketplace subscribe` again after updating access.

Each new **Sell**, **Buy**, or **Trade** listing gets an embed with its items, quantities, enchant levels,
price or trade terms, notes, contact details, and a link to the Marketplace. The feed uses the existing
boss emojis and colors for recognized epics and separate styles for weapons, armor, jewelry, and other items.
Mixed-category lots use a neutral accent with an emoji beside each item.
The Discord contact links to the user's profile when the listing includes a profile URL, a user ID,
or a username from a Discord-linked account.

The feed starts with listings published after the subscription is enabled. It saves delivery progress
and Discord message IDs in Firebase so it can pick up outstanding listings after a restart. Price changes
edit the original card. When a sale price drops, the card shows both amounts with a **📉 Price reduced**
label. Refreshing a listing bumps it on the website. Deleting a listing on the website removes its
Discord post. Price edits and removals apply to posts with a saved Discord message ID. Marketplace
posts have mentions disabled.

## Schedule screenshots

Run `/schedule set-channel` in the server's destination text channel. This
requires **Manage Channels**. The bot needs **View Channel**, **Send Messages**,
**Attach Files**, and **Mention @everyone, @here, and All Roles** in that channel.

Website users signed in with Discord who can post there can use **Send to Discord** on Schedule.
Each screenshot includes an `@everyone` mention. Use `/schedule disable`
to stop publishing from the website on that server.

Configure `SCHEDULE_DISCORD_BOT_TOKEN` on the alliance API with the same bot token.

## Setup

1. Create a Discord application and bot in the [Discord Developer Portal](https://discord.com/developers/applications).
   Enable the **Server Members Intent** because the bot uses the guild member gateway intent.
2. Install the bot in your server with the `bot` and `applications.commands` scopes.
   Grant permissions for the features you want in the destination channels.
3. Use a Firebase service account for the alliance project. Create a local `.env` file or set the same variables
   through your host.

   | Variable | Purpose |
   | --- | --- |
   | `DISCORD_TOKEN` | Bot token from the Discord Developer Portal |
   | `CLIENT_ID` | Discord application ID |
   | `FIREBASE_SERVICE_ACCOUNT_BASE64` | Base64-encoded Firebase service account JSON. For local development, the bot also accepts `serviceAccountKey.json` at the project root. |

4. Install dependencies and start the bot. Node.js 22 or newer is recommended.

   ```sh
   npm ci
   npm start
   ```

The bot registers global slash commands at startup. Run `npm run register` to register them separately.
For Discloud, deploy the repository with its `discloud.config` and set the environment variables on the host.
Keep `.env` and service account files private.

## Development

```sh
npm test
```

The Marketplace integration reads `marketplaceListings` and stores each server's selected channel and
delivery progress under `discord_settings/marketplace/<guildId>`. Event alert settings are in
`discord_settings/guilds/<guildId>`.

### Clan PVP

The bot calculates Clan PVP for Monday through Friday, 19:00–20:00 UTC.
No recurring Firebase event is required. The standard alert settings apply at approximately 18:30 UTC.
To mute one reminder, set `regroups/clanPvp/skips/YYYY-MM-DD` to boolean `true` using the UTC date,
or use Admin → Respawn on the website. Remove that date to restore the reminder before it fires.
This leaves other alerts, the website timer and `/event` unchanged.

**Disable** in Admin → Respawn sets `regroups/clanPvp/disabled/YYYY-MM-DD` to boolean `true`.
Both `/event` and automatic alerts skip that UTC date. Restore removes the flag without changing
any separate Discord-only Skip setting or deleting messages already sent.
