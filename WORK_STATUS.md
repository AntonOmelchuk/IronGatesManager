# Respawn — Discord bot work status

## Shared checkpoint — 2026-12-27 (GitHub snapshot before these docs)

| Repo / branch | Head at audit | State |
| --- | --- | --- |
| Frontend main | [0cf1a079](https://github.com/AntonOmelchuk/boss-schedule/commit/0cf1a079b07f0502525ab2890769a3caff40b098) | #192 merged Dec 24 |
| Frontend dev | [7587ed88](https://github.com/AntonOmelchuk/boss-schedule/commit/7587ed8819fda723f8137707ea19f5e4a39a63e5) | #197 merged Dec 27; package version 1.12.0 |
| Backend main | [592fae54](https://github.com/AntonOmelchuk/alliance-analytics/commit/592fae546101f46a8baf5c3b6f27f93869ac34a7) | #21 merged Dec 23 |
| Backend dev | [3581ef7a](https://github.com/AntonOmelchuk/alliance-analytics/commit/3581ef7ac2a5125ebd923b334d235fcf35a73712) | #30 merged Dec 27 |
| Bot master | [f3305b7c](https://github.com/AntonOmelchuk/IronGatesManager/commit/f3305b7ce752757b3f2040f93c1656adbd2b52b2) | #16 merged Dec 27 |

GitHub compare (main...dev): frontend diverged, 16 ahead / 5 behind; backend diverged, 16 ahead / 10 behind. These are commit ancestry counts, not proof of missing features; review actual diffs and merge conflicts before a release. Do not reset or force-push either branch.

Open functional PRs at audit: [backend #31](https://github.com/AntonOmelchuk/alliance-analytics/pull/31) and [frontend #198](https://github.com/AntonOmelchuk/boss-schedule/pull/198), both target dev. No standalone open GitHub issues or bot PRs were returned. This does not mean there is no backlog; see below. Documentation PRs created after this snapshot are intentionally excluded.

## Resume sequence

1. Recheck the latest commits, open PRs, review comments and checks; the snapshot may be stale.
2. CP Comparison #197 is merged to dev, not pending implementation. Smoke test the shared dev UI against compatible API, including CP Details and member statistics; avoid production mutations.
3. System Status is separate from CP Comparison. Review backend #31 first, then frontend #198 rebased/merged with current dev if necessary. Prior owner requirements: aggregate launches, latest signed-in version and launch mode, nickname search, no visit history, guest aggregates only, and short Settings disclosure without mentioning the admin. The current feature-branch Settings copy was checked and omits that mention. Preserve private status authorization. Review transparency, data minimization, retention and abuse controls; do not expand telemetry without a new decision.
4. Verify the public Firebase read/admin-write rules for Clan PVP disabled dates, private telemetry paths and bot test requests in the actual deployed rules; repository code alone does not confirm them. Verify workers and API deployments before enabling the cancellation control. The stable dev rewrites currently point to the same Render API as production.
5. When authorized, coordinate release: compatible backend deployed first, matching bot deployed for alerts, then frontend. Verify exact hosts, /api/ping, version.json, API contracts, PWA update, Discord routing and UTC cancellations. Do not assume deployment just because a PR merged.

## Audit limits

Read GitHub repository metadata, branch lists, commit history, recent PRs, open issues, source trees, manifests, READMEs and selected source/feature-branch files; recovered prior owner decisions from earlier conversation context. This is not a line-by-line security audit. Runtime deployments, CI outcomes, Firebase Console rules and actual Discord/Google Sheets operations were not checked. Test counts below are quoted from existing PR reports, not re-run here. No app files, data, deployments or rules were changed by the documentation work.

## Bot-specific state

- [#16](https://github.com/AntonOmelchuk/IronGatesManager/pull/16) merged into master: respects Clan PVP disabled dates and weekdays in /event and automatic alerts.
- [#15](https://github.com/AntonOmelchuk/IronGatesManager/pull/15) merged: private simulated Clan PVP tests.
- [#14](https://github.com/AntonOmelchuk/IronGatesManager/pull/14) merged: recurring Clan PVP and per-date Discord Skip.
- [#13](https://github.com/AntonOmelchuk/IronGatesManager/pull/13) merged: ignore disabled clan hall alerts.
- [#10](https://github.com/AntonOmelchuk/IronGatesManager/pull/10) merged: hall directions, prime label and private admin tests.
- [#9](https://github.com/AntonOmelchuk/IronGatesManager/pull/9) merged: Queen Ant alias matching excludes Antharas.
- [#8](https://github.com/AntonOmelchuk/IronGatesManager/pull/8) merged: /help and README include schedule commands; #7 screenshot integration, #6 marketplace deletion/decimal GB, #5 price updates, #1–4 marketplace subscription/permissions/embed iterations.
- #11 and #12 closed without merge; do not resurrect them blindly. Other old feature branches remain. No open bot PR or standalone issues at audit.

## Backlog / verification
- Verify master #16 is deployed on Discloud before relying on website Disable. Test Monday–Friday, weekend and independent Skip/Disable with mocked Firebase and Discord; confirm /event, automated reminder and PWA semantics match. Do not send real @everyone alerts as tests.
- Check private test DM behavior with approved destination, and reconcile conflicting frontend README reference to a designated test channel. Confirm live rules restrict bot alert test requests.
- Run npm test on current bot baseline if preparing a release; no test execution performed during docs audit.
- Verify Marketplace subscription/price-edit/delete sync and Schedule channel membership/permissions only in authorized test guild or mocked tests. Existing features should not be reimplemented solely because old chat reports an issue.
