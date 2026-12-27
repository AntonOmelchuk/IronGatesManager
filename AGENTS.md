# AGENTS.md — Respawn development

## Start every task
1. Read this file, [PROJECT_CONTEXT.md](PROJECT_CONTEXT.md), [WORK_STATUS.md](WORK_STATUS.md) and README.md. Treat the status file as a dated checkpoint, not live truth.
2. Inspect the current checkout/status, branches, latest commits, open PRs and changed files. Do not overwrite local/uncommitted work or lose previous modifications. Reuse existing branches when continuing their exact task.
3. Identify relevant contracts in all three repositories before cross-service changes. Check [frontend](https://github.com/AntonOmelchuk/boss-schedule), [backend](https://github.com/AntonOmelchuk/alliance-analytics), [bot](https://github.com/AntonOmelchuk/IronGatesManager) as needed.
4. Confirm assumptions against actual source. Never infer deployed state from a merged PR, and distinguish verified facts, reported tests, and unresolved questions.

## Workflow
- Keep the requested scope; do not refactor unrelated modules or change business rules without a requirement. Prefer existing patterns, helpers, constants and translations instead of duplicate logic.
- Use focused topic branches and PRs targeting the integration branch shown below. Do not push directly to the release branch, force-push, merge or deploy without the owner's request. Avoid mixing unrelated features in one PR.
- Validate affected behavior with automated tests and meaningful edge cases; run build/lint where available. For UI changes verify desktop and mobile in both EN/UK; respect the existing visual hierarchy and navigation.
- Shared dev and production use real data. Use mocks or a dedicated test environment for mutation tests. Do not modify real Firebase rules, data, Discord settings, Google Sheets, tokens or deployment config as a side effect. Never commit credentials or personal records.
- Keep actual authorization checks server-side / in RTDB rules as appropriate. Do not broaden access simply to clear an error. Public repos must not contain private data.
- Update WORK_STATUS.md at meaningful handoff points: exact branch/SHA, PR links and state, actual tests, remaining tasks, dependency/deployment order, any unverified runtime state. Update PROJECT_CONTEXT.md when contracts change. Keep all three status files aligned if the change crosses repos.
- Report concrete results and caveats in Ukrainian when communicating with Anton; code and repo docs follow the repository's English conventions.

## Bot-specific instructions

- Use focused topic branches targeting `master`; no permanent dev branch observed. Do not deploy by merging without owner approval.
- Keep command definitions, handlers, deploy registration and /help plus README in sync. Reuse event style/embed builders; keep UTC and Firebase paths aligned with web/backend. No duplicate alerts, no unexpected mentions.
- Node.js >=22 recommended, CommonJS, discord.js 14 and Firebase Admin SDK. `npm ci`, `npm test`; use mocked DB/Discord for tests. Do not run `npm start` or `npm run register` with live credentials as an automated check.
- Keep .env, service account and token private. Respect actual Discord permissions and guild-specific subscriptions. Test cards in approved private destinations only, no @everyone.
