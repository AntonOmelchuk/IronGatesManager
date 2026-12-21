const assert = require("node:assert/strict");
const { test } = require("node:test");
const { ChannelType, PermissionFlagsBits, PermissionsBitField } = require("discord.js");
const { sendAlertTest } = require("../alert-tests");
const { buildGroupedEventEmbed, isEventInPrimeTime, parseEvent, readPrimeTime } = require("../event-alerts");

const now = Date.UTC(2026, 11, 21, 8);
const prime = { from: "07:00", to: "23:00" };
const at = (hour) => Date.UTC(2026, 11, 21, hour);
const hall = { event: "Bandit Stronghold", type: "ch", day: 1, time: "10:30", location: "  Oren → North  " };
const embed = (...events) => buildGroupedEventEmbed(events, "Regroup", prime).toJSON();
const snapshotOf = (value) => ({ val: () => value });

test("prime hours use admin settings, then legacy settings and the website default", async () => {
  const legacy = { from: "18:00", to: "02:00" };
  const values = { "regroups/prime_time": prime, prime_time: legacy };
  const db = { ref: (path) => ({ once: async () => snapshotOf(values[path]) }) };
  assert.deepEqual(await readPrimeTime(db), prime);
  delete values["regroups/prime_time"];
  assert.deepEqual(await readPrimeTime(db), legacy);
  delete values.prime_time;
  assert.deepEqual(await readPrimeTime(db), prime);
  assert.equal(isEventInPrimeTime(at(7), prime), true);
  assert.equal(isEventInPrimeTime(at(23), prime), false);
  assert.equal(isEventInPrimeTime(at(18), legacy), true);
  assert.equal(isEventInPrimeTime(at(1), legacy), true);
  assert.equal(isEventInPrimeTime(at(2), legacy), false);
  assert.equal(isEventInPrimeTime(at(10), legacy), false);
});

test("siege names are formatted independently of stored keys, with one Out prime marker", () => {
  const siege = (city) => parseEvent("Siege: " + city, { category: "siege", respawnTimestamp: at(3) / 1000 });
  assert.equal(siege("Aden").id, "Siege: Aden");
  assert.equal(embed(siege("Aden"), siege("Giran")).title, "🏰 Regroup: Siege Aden, Siege Giran 🔴 (Out prime)");
  const long = embed(siege("x".repeat(300))).title;
  assert.ok(long.endsWith("(Out prime)") && long.length <= 256);
  assert.equal(embed({ ...siege("Aden"), timestampMs: now }).title, "🏰 Regroup: Siege Aden");
});

test("weekly clan halls use UTC including Sunday and roll forward after the start", () => {
  const today = parseEvent("h1", { ...hall, respawnTimestamp: 12345 }, now);
  assert.equal(today.timestampMs, Date.UTC(2026, 11, 21, 10, 30));
  assert.equal(parseEvent("h1", hall, at(11)).timestampMs, Date.UTC(2026, 11, 28, 10, 30));
  assert.equal(parseEvent("h2", { ...hall, day: "0", time: "00:00" }, now).timestampMs, Date.UTC(2026, 11, 27));
  assert.equal(embed(today).fields[2].value, "Oren → North");
  const other = parseEvent("h3", { category: "ch", event: "Castle", location: "Aden", timestamp: today.timestampMs });
  const directions = embed(today, other).fields[2].value;
  assert.match(directions, /Bandit Stronghold.*Oren/);
  assert.match(directions, /Castle.*Aden/);
  assert.equal(embed({ ...today, location: "" }).fields.length, 2);
});

test("epic formatting keeps Queen Ant separate from Antharas and ignores unrelated locations", () => {
  const epic = (event, type) => parseEvent(type, { event, type, respawnTimestamp: now, location: "hidden" });
  const ant = embed(epic("Queen Ant", "qa"));
  const dragon = embed(epic("Antharas", "antharas"));
  assert.match(ant.title, /^🐜/);
  assert.match(dragon.title, /^🐉/);
  assert.notEqual(ant.color, dragon.color);
  assert.equal(ant.fields.length, 2);
});

const guildId = "1488237199336935679";
const channelId = "1502222366284185781";
const messageUrl = `https://discord.com/channels/${guildId}/${channelId}/123456789012345678`;

function fixture({ role = "ADMIN", liveRole = role, createdAt = now, key = "hall", channel = {} } = {}) {
  const uid = "123456789012345678";
  const messages = [];
  const request = { id: "req", eventKey: key, startMs: at(23), createdAt, status: "pending",
    channelId: "987654321098765432", guildId: "987654321098765431" };
  let current = request;
  const testRef = { transaction: async (fn) => {
    const next = fn(current);
    if (next) current = next;
    return { committed: !!next, snapshot: snapshotOf(current) };
  } };
  const snapshot = {
    key: uid,
    child: (field) => snapshotOf(field === "role" ? role : request),
    ref: { child: (field) => field === "role" ? { once: async () => snapshotOf(liveRole) } : testRef },
  };
  const db = { ref: (path) => ({
    once: async () => snapshotOf(prime),
    child: (key) => ({ once: async () => snapshotOf(path === "regroups/events" && key === "hall" ? hall : null) }),
  }) };
  const client = { user: { id: "bot" }, channels: { fetch: async (id) => ({
    id, guildId, type: ChannelType.GuildText,
    permissionsFor: () => new PermissionsBitField([
      PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks,
    ]),
    send: async (message) => {
      messages.push({ id, message });
      return { url: messageUrl };
    },
    ...channel,
  }) } };
  const recent = new Map();
  return { uid, messages, recent, run: () => sendAlertTest({ db, client, snapshot, recent, now }),
    status: () => current.status, url: () => current.messageUrl };
}

test("tests use only the fixed channel, return a message link and suppress mentions and duplicates", async () => {
  const f = fixture();
  await Promise.all([f.run(), f.run()]);
  assert.equal(f.status(), "sent");
  assert.equal(f.messages.length, 1);
  const [{ id, message }] = f.messages;
  assert.equal(id, channelId);
  assert.equal(f.url(), messageUrl);
  assert.deepEqual(message.allowedMentions.parse, []);
  assert.equal(message.content, undefined);
  const card = message.embeds[0].toJSON();
  assert.match(card.author.name, /TEST/);
  assert.match(card.title, /Out prime/);
  assert.equal(card.fields[2].value, "Oren → North");
});

test("tests fail closed if the server, channel, type or permissions do not match", async () => {
  for (const channel of [{ guildId: "other" }, { id: "other" }, { type: ChannelType.GuildForum },
    { permissionsFor: () => new PermissionsBitField([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages]) }]) {
    const f = fixture({ channel });
    await f.run();
    assert.equal(f.status(), "channelUnavailable");
    assert.equal(f.messages.length, 0);
    assert.equal(f.url(), undefined);
  }
});

test("test delivery rejects expired, unauthorized, duplicate and invalid requests", async () => {
  for (const options of [{ role: "MEMBER" }, { liveRole: "MEMBER" }, { createdAt: now - 31000 },
    { key: "../users" }, { key: "missing" }]) {
    const f = fixture(options);
    await f.run();
    assert.equal(f.messages.length, 0);
  }
  const f = fixture();
  f.recent.set(f.uid, now - 1000);
  await f.run();
  assert.equal(f.status(), "cooldown");
  assert.equal(f.messages.length, 0);
});
