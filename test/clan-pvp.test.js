const { test } = require("node:test");
const assert = require("node:assert/strict");
const { nextClanPvp, applyClanPvpSkip } = require("../clan-pvp");
const { buildGroupedEventEmbed } = require("../event-alerts");

const at = (day, hour = 19) => Date.UTC(2026, 11, day, hour);
test("Clan PVP follows UTC and jumps from Saturday to Monday", () => {
  for (const day of [21, 22, 23, 24, 25, 26]) {
    assert.equal(nextClanPvp(at(day, 18)).timestampMs, at(day));
  }
  assert.equal(nextClanPvp(at(26) + 1).timestampMs, at(28));
  assert.equal(nextClanPvp(at(27, 10)).timestampMs, at(28));
  const embed = buildGroupedEventEmbed([nextClanPvp(at(21, 18))], "Regroup").toJSON();
  assert.match(embed.title, /⚔️ Regroup: Clan PVP/);
  assert.deepEqual(embed.fields.map(({ name }) => name), ["⏰ Start Time", "⏳ Countdown"]);
});

test("only the selected UTC date and automatic PVP alert are muted", async () => {
  const db = { ref: (path) => ({ once: async () => ({ val: () => path === "regroups/clanPvp/skips/2026-12-23" }) }) };
  const boss = { type: "qa", timestampMs: at(23) };
  const pvp = nextClanPvp(at(23, 18));
  assert.deepEqual(await applyClanPvpSkip(db, [boss, pvp]), [boss]);
  assert.deepEqual(await applyClanPvpSkip(db, [boss]), [boss]);
  const next = nextClanPvp(at(24, 18));
  assert.deepEqual(await applyClanPvpSkip(db, [next]), [next]);
});
