# Respawn — Discord bot context
Last reviewed: 2026-12-27, master f3305b7c.

## Shared project map

Respawn is the Lineage II alliance management project (The 3rd Side / Iron Gates), not a single repository.

| Repository | Responsibility | Integration branch / release branch |
| --- | --- | --- |
| [boss-schedule](https://github.com/AntonOmelchuk/boss-schedule) | React web app and PWA | dev / main |
| [alliance-analytics](https://github.com/AntonOmelchuk/alliance-analytics) | FastAPI analytics, OAuth, Web Push and Discord publishing | dev / main |
| [IronGatesManager](https://github.com/AntonOmelchuk/IronGatesManager) | Node.js Discord bot | topic branch / master |

Production: https://iron-gates.vercel.app/  
Stable shared development: https://iron-gates-git-dev-tobe-l2.vercel.app/

Both stable websites use the same live Firebase data and forward /api requests to the Render backend. A DEV label does not mean sandbox data. Verify the deployed versions independently of GitHub branch heads. The bot also uses the shared Firebase database. Never run write-oriented smoke tests, Discord broadcasts, real push sends, OAuth changes or sheet writes against live services without an explicitly approved test scope. Use mocks, fixtures and a dedicated test destination.

## Cross-repository contracts

- Time calculations use UTC for schedules and calendar periods; user-facing times may be localized. Clan PVP is Mon–Fri 19:00–20:00 UTC, an independent recurring event. `regroups/clanPvp/skips/YYYY-MM-DD` suppresses only its automatic Discord reminder; `disabled/YYYY-MM-DD` cancels that occurrence on the site, in /event, in automatic Discord alerts and personal Web Push. Restore removes only the selected flag. Already sent messages are not deleted. All three apps must stay aligned.
- Firebase RTDB supplies live schedules, ownership, profiles/roles, CP directory, Marketplace and bot settings. Google Sheets/CSV supplies DKP, attendance and loot. The backend mediates protected access; clients must not be granted broad database writes. Never expose credentials, private identifiers, member records or live data snapshots in these public repositories.
- CP roster and attendance are different sources. The active/seasonal directory combines sheet and manual roster data; DKP overview and AllyActivities drive alliance points/attendance; a CP's linked AllyActivity sheet drives individual member statistics. No automatic nickname merging or sheet writes when reading statistics.
- Marketplace: public viewing, guests and Discord-linked accounts may post; maintain ownership rules and moderation. GB is default; 1 GB = 500,000,000 Adena, 1 KK = 1,000,000 Adena; decimal GB, multiple items, Sell/Buy/Trade and Offers. Bump is normally allowed after 24h (moderator exception in UI). Discord delivery is per subscribed guild; price edits update the existing card, not a new post; refresh does not re-post; deletion removes the linked Discord message. Keep website and embed conversion in sync.
- Schedule screenshots: website initiates; backend verifies Discord access and publishes to the guild's configured channel; bot manages /schedule set-channel and /schedule disable. Scheduled screenshot messages mention @everyone; Marketplace messages do not. Never use live pings for tests.
- Preserve existing access roles, identity flows, cache contracts, translations and responsive UX. Review cross-repo changes together, deploy compatible API and notification workers before clients that need them.

## Bot architecture

Node.js CommonJS, discord.js 14, firebase-admin, dotenv. package scripts: npm test (node --test), npm start (index.js), npm run register (deploy-commands.js). Discloud config exists; actual deployment not verified. README lists setup and secret names; never commit values.

- index.js: runtime, command handlers, subscriptions and worker integration.
- commands.js / deploy-commands.js: command definitions and registration. Keep /help and README current.
- clan-pvp.js, event-alerts.js, event-style.js, alert-tests.js: recurring event, automatic alerts, shared /event embeds and admin test flow.
- marketplace.js, marketplace-embed.js, marketplace-price.js: listing delivery, persisted progress/message IDs, embed styling, price calculation.
- test/: clan-pvp, event-alerts, marketplace tests.

## Commands and event behavior

/event shows next regroup/event/boss, combines simultaneous events, uses @everyone as documented; /alerts mode:all|prime|off manages automatic reminders by guild. Prime window from regroups/prime_time, legacy prime_time or 07:00–23:00 UTC; inclusive start, exclusive end, handles overnight. Clan hall schedule day Sunday=0; location optional from regroups/events; Skip clan hall rules respected. Siege labels are display-only. Clan PVP recurring UTC behavior shared above.

/pvp requires linked member; /top rankings, /ally roster image, /help private guide. /marketplace subscribe/status/unsubscribe and /schedule set-channel/disable require Manage Channels. Destination permissions are feature-specific (see README); 50001 means Missing Access. Marketplace delivery persists per guild at discord_settings/marketplace/<guildId>; event settings in discord_settings/guilds/<guildId>. Schedule uses discord_settings/schedule (server-managed, no client writes).

Marketplace cards update in place on price edits; reduced sale price shows old/new amounts and Price reduced label; no new price-change post. Refresh website only, delete linked message. Start after subscription, preserve retry/dedup behavior. No mentions on listings.

Admin bot alert tests: current bot README/master uses signed-in administrator's DMs; read users/<Discord ID>/botAlertTest, re-check ADMIN, destination from verified profile, 30-second expiry, five-second per-admin per-process limit; simulated Clan PVP start even on skipped dates or weekends, never modify real schedule, disable mentions. Older frontend README describes a designated channel; confirm deployed behavior, prefer current code over stale docs.
