const assert = require("node:assert/strict");
const { test } = require("node:test");
const { ChannelType, PermissionFlagsBits, RESTJSONErrorCodes } = require("discord.js");
const commands = require("../commands");
const { EVENT_EMOJIS, EPIC_COLORS } = require("../event-style");
const { buildMarketplaceEmbed } = require("../marketplace-embed");
const { deliverMarketplaceListings, handleMarketplaceCommand, listAnnouncements } = require("../marketplace");

const createdAt = 1_768_000_000_000;

function listing(overrides = {}) {
  return {
    type: "sell",
    createdAt,
    items: { 0: { category: "weapon", name: "Draconic Bow", enchant: 4, quantity: 2 } },
    price: { mode: "fixed", currency: "Adena", amount: 40_000_001 },
    contacts: { game: "Trader", discord: "trader", telegram: "@trader" },
    ...overrides,
  };
}

function fixture() {
  const saved = {
    guild: { channelId: "channel", enabledAt: createdAt - 1, subscriptionId: "subscription" },
  };
  const posts = [];
  const edits = [];
  const deletions = [];
  const liveListings = new Set();
  const channel = {
    id: "channel",
    guildId: "guild",
    type: ChannelType.GuildText,
    permissionsFor: () => ({ has: () => true }),
    send: async (message) => ({ id: `message-${posts.push(message)}` }),
    messages: { edit: async (id, message) => edits.push({ id, message }), delete: async (id) => deletions.push(id) },
  };
  const client = { user: { id: "bot" }, channels: { fetch: async () => channel } };
  const db = {
    ref(path) {
      if (path === "marketplaceListings") {
        return { child: (id) => ({ get: async () => ({ exists: () => liveListings.has(id) }) }) };
      }
      assert.equal(path, "discord_settings/marketplace");
      return {
        get: async () => ({ val: () => structuredClone(saved) }),
        child: (guild) => ({
          get: async () => ({ val: () => structuredClone(saved[guild]) }),
          transaction: async (update) => {
            if (update(null) === undefined) return;
            const next = update(saved[guild]);
            if (next !== undefined) saved[guild] = next;
          },
          remove: async () => { delete saved[guild]; },
        }),
      };
    },
  };
  return { client, db, channel, saved, posts, edits, deletions, liveListings };
}

test("one slash command list contains the existing commands and marketplace channel controls", () => {
  const market = commands.find((command) => command.name === "marketplace");
  assert.deepEqual(commands.map((command) => command.name).sort(),
    ["alerts", "ally", "event", "help", "marketplace", "pvp", "schedule", "top"]);
  const schedule = commands.find((command) => command.name === "schedule");
  assert.deepEqual(schedule.options.map((option) => option.name), ["set-channel", "disable"]);
  assert.equal(market.default_member_permissions, String(PermissionFlagsBits.ManageChannels));
  assert.deepEqual(market.options.map((option) => option.name), ["subscribe", "status", "unsubscribe"]);
  assert.deepEqual(market.options[0].options[0].channel_types, [ChannelType.GuildText, ChannelType.GuildAnnouncement]);
  assert.equal(commands.find((command) => command.name === "alerts").options[0].name, "mode");
});

test("embeds match Marketplace fields, category colors, and existing epic presets", () => {
  const sell = buildMarketplaceEmbed(listing()).toJSON();
  assert.equal(sell.color, 0xfb7185);
  assert.match(sell.title, /Sell · Draconic Bow \+4 ×2/);
  assert.doesNotMatch(sell.description, /Draconic Bow/);
  assert.equal(sell.url, "https://iron-gates.vercel.app/alliance/marketplace");
  assert.equal(sell.description, "**💰 Price** · 40.000001KK Adena");
  assert.equal(sell.fields[0].name, "📇 Contacts");
  assert.match(sell.fields[0].value, /Nickname.*Trader/);
  const negotiable = buildMarketplaceEmbed(listing({ price: { mode: "negotiable" } })).toJSON();
  assert.equal(negotiable.description, "**💰 Price** · Offers");
  const buy = buildMarketplaceEmbed(listing({
    type: "buy",
    items: [{ category: "epic", catalogId: "epic_queen_ant", name: "Ring of Queen Ant", quantity: 1 }],
    price: { mode: "fixed", currency: "GB", amount: 2 },
  })).toJSON();
  assert.match(buy.title, new RegExp(EVENT_EMOJIS.qa));
  assert.equal(buy.color, Number.parseInt(EPIC_COLORS.QueenAnt.slice(1), 16));
  assert.equal(buy.description, "**💰 Price** · 2 GB");
  const manualEpic = buildMarketplaceEmbed(listing({
    items: [{ category: "epic", name: "Ring of Baium" }],
  })).toJSON();
  assert.match(manualEpic.title, new RegExp(EVENT_EMOJIS.baium));
  const trade = buildMarketplaceEmbed(listing({
    type: "trade",
    items: [{ name: "Armor", category: "armor" }, { name: "Ring", category: "jewelry" }],
    tradeTerms: "Your offers",
  })).toJSON();
  assert.equal(trade.color, 0x64748b);
  assert.match(trade.description, /🛡️ Armor\n💎 Ring/);
  assert.match(trade.description, /\*\*🤝 Looking for\*\* · Your offers/);
  assert.equal(buildMarketplaceEmbed({ type: "other" }), null);
});

test("Discord contact uses the profile ID or linked account and leaves guest usernames as text", () => {
  const ownerUid = "123456789012345678";
  const otherId = "987654321098765432";
  const contact = (discord, uid = ownerUid) =>
    buildMarketplaceEmbed(listing({ ownerUid: uid, contacts: { discord } })).toJSON().fields[0].value;
  assert.equal(contact("Trader#1234"), `**Discord** · [Trader#1234](https://discord.com/users/${ownerUid})`);
  assert.equal(contact(otherId, "anon"), `**Discord** · [${otherId}](https://discord.com/users/${otherId})`);
  const otherProfile = `https://discord.com/users/${otherId}`;
  assert.equal(contact(otherProfile), `**Discord** · [${otherProfile}](${otherProfile})`);
  assert.equal(contact("Trader", "anonymous-owner"), "**Discord** · Trader");
  assert.match(contact("[Trader](https://example.org)"), /\\\[Trader\]/);
});

test("subscription preserves its cursor when reselected, requires guild permissions, and supports removal", async () => {
  const { client, db, saved, channel } = fixture();
  let reply;
  let action = "subscribe";
  let permitted = false;
  const interaction = {
    guildId: "guild",
    client,
    user: { id: "member" },
    memberPermissions: { has: () => permitted },
    options: { getSubcommand: () => action, getChannel: () => channel },
    editReply: async (content) => { reply = content; },
  };
  await handleMarketplaceCommand(interaction, { db, timestamp: createdAt });
  assert.match(reply, /Manage Channels/);
  permitted = true;
  saved.guild.cursor = { createdAt, listingIds: ["a"] };
  await handleMarketplaceCommand(interaction, { db, timestamp: createdAt });
  assert.deepEqual(saved.guild.cursor.listingIds, ["a"]);
  action = "status";
  await handleMarketplaceCommand(interaction, { db });
  assert.match(reply, /<#channel>/);
  action = "unsubscribe";
  await handleMarketplaceCommand(interaction, { db });
  assert.equal(saved.guild, undefined);
});

test("a channel with missing Discord access gets a permission hint and keeps the existing subscription", async () => {
  const { client, db, saved, channel } = fixture();
  saved.guild.channelId = "previous";
  const interaction = {
    guildId: "guild",
    client,
    user: { id: "member" },
    memberPermissions: { has: () => true },
    options: { getSubcommand: () => "subscribe", getChannel: () => channel },
    editReply: async (content) => content,
  };
  client.channels.fetch = async () => {
    throw Object.assign(new Error("Missing Access"), { code: RESTJSONErrorCodes.MissingAccess });
  };
  const unavailable = await handleMarketplaceCommand(interaction, { db, timestamp: createdAt });
  assert.match(unavailable, /cannot access <#channel>/);
  assert.match(unavailable, /View Channel.*Send Messages.*Embed Links/);
  assert.equal(saved.guild.channelId, "previous");

  client.channels.fetch = async () => channel;
  channel.permissionsFor = () => ({ has: (flag) => flag !== PermissionFlagsBits.EmbedLinks });
  const missing = await handleMarketplaceCommand(interaction, { db, timestamp: createdAt });
  assert.match(missing, /\*\*Embed Links\*\*/);
  assert.doesNotMatch(missing, /View Channel|Send Messages/);
  assert.equal(saved.guild.channelId, "previous");

  channel.permissionsFor = () => ({ has: () => true });
  const success = await handleMarketplaceCommand(interaction, { db, timestamp: createdAt });
  assert.match(success, /will be sent to <#channel>/);
  assert.equal(saved.guild.channelId, "channel");
});

test("only new listings are sent, including separate listings with the same publication time", async () => {
  const { client, db, posts, saved } = fixture();
  const run = (records) => deliverMarketplaceListings({ client, db, announcements: listAnnouncements(records) });
  const original = listing({ description: "@everyone <@123>" });
  await run({ old: listing({ createdAt: createdAt - 1 }), z: original });
  assert.equal(posts.length, 1);
  assert.deepEqual(posts[0].allowedMentions, { parse: [] });
  assert.equal(posts[0].enforceNonce, true);
  assert.doesNotMatch(posts[0].embeds[0].toJSON().description, /@everyone|<@123>/);
  await run({ z: { ...original, publishedAt: createdAt + 10 }, a: listing() });
  assert.equal(posts.length, 2);
  assert.deepEqual(saved.guild.cursor, { createdAt, listingIds: ["z", "a"] });
  await run({ z: original, a: listing() });
  assert.equal(posts.length, 2);
});

test("a failed send leaves a listing pending and retries it with the same nonce", async (t) => {
  t.mock.method(console, "error", () => {});
  const { client, db, posts, saved, channel } = fixture();
  const send = channel.send;
  let firstNonce;
  channel.send = async (message) => {
    channel.send = send;
    firstNonce = message.nonce;
    throw new Error("Temporary send failure");
  };
  const announcements = listAnnouncements({ listing: listing() });
  await deliverMarketplaceListings({ client, db, announcements });
  assert.equal(saved.guild.cursor, undefined);
  await deliverMarketplaceListings({ client, db, announcements });
  assert.equal(posts[0].nonce, firstNonce);
  assert.deepEqual(saved.guild.cursor.listingIds, ["listing"]);
});

test("refresh is silent and a price drop edits the same Discord post", async () => {
  const { client, db, posts, saved, edits } = fixture();
  const run = (record) => deliverMarketplaceListings({ client, db, announcements: listAnnouncements({ lot: record }) });
  const original = listing({ price: { mode: "fixed", currency: "GB", amount: 7 } });
  await run(original);
  assert.equal(saved.guild.posts.lot.messageId, "message-1");
  await run({ ...original, updatedAt: createdAt + 1, publishedAt: createdAt + 1 });
  assert.equal(edits.length, 0);

  const reduced = { ...original, updatedAt: createdAt + 2, price: { ...original.price, amount: 6 } };
  await run(reduced);
  assert.equal(posts.length, 1);
  assert.equal(edits.length, 1);
  assert.equal(edits[0].id, "message-1");
  assert.equal(edits[0].message.embeds[0].toJSON().description, "**💰 Price** · ~~7 GB~~ → 6 GB · 📉 **Price reduced**");
  await run(reduced);
  assert.equal(edits.length, 1);

  await run({ ...reduced, updatedAt: createdAt + 3, price: { ...original.price, amount: 8 } });
  assert.equal(edits[1].message.embeds[0].toJSON().description, "**💰 Price** · 8 GB");
  assert.equal(saved.guild.posts.lot.price.amount, 8);
});

test("a delivery retry after a price change reconciles the Discord message returned for the existing nonce", async () => {
  const { client, db, channel, edits, saved } = fixture();
  const run = (record) => deliverMarketplaceListings({ client, db, announcements: listAnnouncements({ lot: record }) });
  const price = { mode: "fixed", currency: "GB", amount: 7 };
  const original = listing({ price });
  const originalEmbed = buildMarketplaceEmbed(original).toJSON();
  channel.send = async () => ({ id: "sent-before-checkpoint", embeds: [originalEmbed] });

  await run({ ...original, updatedAt: createdAt + 1, price: { ...price, amount: 6 } });
  assert.equal(edits[0].id, "sent-before-checkpoint");
  assert.equal(edits[0].message.embeds[0].toJSON().description, "**💰 Price** · 6 GB");
  assert.equal(saved.guild.posts.lot.price.amount, 6);
});

test("only sale reductions are highlighted, and currency changes compare the equivalent Adena", async () => {
  const { client, db, edits } = fixture();
  const run = (records) => deliverMarketplaceListings({ client, db, announcements: listAnnouncements(records) });
  const gb = { mode: "fixed", currency: "GB", amount: 1 };
  const equivalent = { mode: "fixed", currency: "Adena", amount: 500_000_000 };
  const decrease = { ...equivalent, amount: 400_000_000 };
  await run({ sell: listing({ price: gb }), buy: listing({ type: "buy", price: gb }) });
  await run({ sell: listing({ price: equivalent, updatedAt: createdAt + 1 }) });
  assert.equal(edits[0].message.embeds[0].toJSON().description, "**💰 Price** · 500KK Adena");
  await run({ sell: listing({ price: decrease, updatedAt: createdAt + 2 }) });
  assert.match(edits[1].message.embeds[0].toJSON().description, /500KK Adena~~ → 400KK Adena · 📉/);

  const buyFixture = fixture();
  const runBuy = (record) => deliverMarketplaceListings({
    client: buyFixture.client, db: buyFixture.db, announcements: listAnnouncements({ buy: record }),
  });
  await runBuy(listing({ type: "buy", price: gb }));
  await runBuy(listing({ type: "buy", price: decrease, updatedAt: createdAt + 1 }));
  assert.equal(buyFixture.edits[0].message.embeds[0].toJSON().description, "**💰 Price** · 400KK Adena");
});

test("legacy and deleted Discord posts are never reposted on price edits", async () => {
  const { client, db, channel, posts, saved, edits } = fixture();
  const run = (records) => deliverMarketplaceListings({ client, db, announcements: listAnnouncements(records) });
  saved.guild.cursor = { createdAt, listingIds: ["legacy"] };
  await run({ legacy: listing({ price: null, updatedAt: createdAt + 1 }) });
  assert.equal(posts.length, 0);
  const addedAt = createdAt + 2;
  await run({ tracked: listing({ createdAt: addedAt }) });
  channel.messages.edit = async () => {
    throw Object.assign(new Error("Unknown Message"), { code: RESTJSONErrorCodes.UnknownMessage });
  };
  const repriced = listing({ createdAt: addedAt, updatedAt: addedAt + 1, price: null });
  await run({ tracked: repriced });
  await run({ tracked: repriced });
  assert.equal(posts.length, 1);
  assert.equal(edits.length, 0);
  assert.equal(saved.guild.posts.tracked, undefined);
});

test("decimal GB prices display and compare without rounding to whole GB", () => {
  const { normalizePrice, formatPrice, isPriceReduction } = require("../marketplace-price");
  const gb = (amount) => normalizePrice({ mode: "fixed", currency: "GB", amount });
  assert.equal(formatPrice(gb(4.5)), "4.5 GB");
  assert.equal(formatPrice(gb(0.01)), "0.01 GB");
  assert.equal(isPriceReduction(gb(5), gb(4.5)), true);
  const adena = normalizePrice({ mode: "fixed", currency: "Adena", amount: 500_000_000 });
  assert.equal(isPriceReduction(adena, gb(1)), false);
  assert.equal(isPriceReduction(adena, gb(0.99)), true);
  assert.equal(gb(0), null);
});

test("removed website lots delete only the tracked Discord message and retry transient errors", async (t) => {
  t.mock.method(console, "error", () => {});
  const { client, db, saved, channel, deletions, liveListings } = fixture();
  const run = (records) => deliverMarketplaceListings({ client, db, announcements: listAnnouncements(records) });
  await run({ lot: listing() });
  liveListings.add("lot");
  await run({});
  assert.equal(deletions.length, 0);
  assert.equal(saved.guild.posts.lot.messageId, "message-1");

  liveListings.delete("lot");
  const remove = channel.messages.delete;
  channel.messages.delete = async () => { throw new Error("Temporary failure"); };
  await run({});
  assert.equal(saved.guild.posts.lot.messageId, "message-1");
  channel.messages.delete = remove;
  await run({});
  await run({});
  assert.deepEqual(deletions, ["message-1"]);
  assert.equal(saved.guild.posts.lot, undefined);
});
