const { EmbedBuilder, escapeMarkdown } = require("discord.js");
const { EVENT_EMOJIS, EPIC_COLORS } = require("./event-style");

const MARKETPLACE_URL = "https://iron-gates.vercel.app/alliance/marketplace";
const LISTING_TYPES = {
  sell: { label: "Sell", dealLabel: "💰 Price" },
  buy: { label: "Buy", dealLabel: "💰 Price" },
  trade: { label: "Trade", dealLabel: "🤝 Looking for" },
};
const DISCORD_ID = /^\d{17,20}$/;
const DISCORD_NAME = /^@?[a-z\d_.]{2,32}(?:#\d{4})?$/i;
const DISCORD_PROFILE =
  /^(?:https?:\/\/)?(?:www\.)?discord\.com\/users\/(\d{17,20})\/?$/i;
const DESCRIPTION_LIMIT = 4096;
const CATEGORY_STYLES = {
  weapon: ["⚔️", "#FB7185"],
  armor: ["🛡️", "#38BDF8"],
  jewelry: ["💎", "#A78BFA"],
  epic: ["🏆", "#FBBF24"],
  other: ["📦", "#64748B"],
};
const EPIC_STYLES = {
  epic_queen_ant: [EVENT_EMOJIS.qa, EPIC_COLORS.QueenAnt],
  epic_core: [EVENT_EMOJIS.core, EPIC_COLORS.Core],
  epic_orfen: [EVENT_EMOJIS.orfen, EPIC_COLORS.Orfen],
  epic_zaken: [EVENT_EMOJIS.zaken, EPIC_COLORS.Zaken],
  epic_baium: [EVENT_EMOJIS.baium, EPIC_COLORS.Baium],
  epic_frintezza: [EVENT_EMOJIS.tezza, EPIC_COLORS.Frintezza],
  epic_antharas: [EVENT_EMOJIS.antharas, EPIC_COLORS.Antharas],
  epic_valakas: [EVENT_EMOJIS.valakas, EPIC_COLORS.Valakas],
};
const EPIC_NAMES = [
  [/\b(?:queen ant|qa|aq)\b/i, "epic_queen_ant"],
  [/\bcore\b/i, "epic_core"],
  [/\borfen\b/i, "epic_orfen"],
  [/\bzaken\b/i, "epic_zaken"],
  [/\bbaium\b/i, "epic_baium"],
  [/\b(?:frintezza|tezza)\b/i, "epic_frintezza"],
  [/\bantharas\b/i, "epic_antharas"],
  [/\bvalakas\b/i, "epic_valakas"],
];
const adenaFormatter = new Intl.NumberFormat("en", {
  maximumFractionDigits: 6,
  useGrouping: false,
});

function safeText(value, limit) {
  if (typeof value !== "string") return "";
  const trimmed = value.trim();
  const text =
    trimmed.length > limit ? trimmed.slice(0, limit - 1) + "…" : trimmed;
  const sanitized = text
    .replace(/<(?=[@#])/g, "<\u200b")
    .replace(/@(everyone|here)\b/gi, "@\u200b$1");
  return escapeMarkdown(sanitized, { maskedLink: true });
}

function itemCategory(item) {
  return Object.hasOwn(CATEGORY_STYLES, item.category)
    ? item.category
    : "other";
}

function itemStyle(item) {
  const category = itemCategory(item);
  if (category === "epic") {
    if (Object.hasOwn(EPIC_STYLES, item.catalogId))
      return EPIC_STYLES[item.catalogId];
    const epic = EPIC_NAMES.find(([pattern]) => pattern.test(item.name));
    if (epic) return EPIC_STYLES[epic[1]];
  }
  return CATEGORY_STYLES[category];
}

function formatPrice(price) {
  const amount = price?.amount;
  if (price?.mode !== "fixed" || !Number.isSafeInteger(amount) || amount < 1)
    return "Offers";
  if (price.currency === "Adena")
    return `${adenaFormatter.format(amount / 1_000_000)}KK Adena`;
  if (price.currency === "GB") return `${amount} GB`;
  return "Offers";
}

function formatItem(item) {
  const quantity =
    Number.isInteger(item.quantity) &&
    item.quantity > 1 &&
    item.quantity <= 9999
      ? ` ×${item.quantity}`
      : "";
  const enchant =
    Number.isInteger(item.enchant) && item.enchant >= 0 && item.enchant <= 16
      ? ` +${item.enchant}`
      : "";
  return `${safeText(item.name.replace(/\s+/g, " "), 100)}${enchant}${quantity}`;
}

function formatDiscordContact(contact, ownerUid) {
  if (typeof contact !== "string") return "";
  const value = contact.trim();
  const explicitId =
    DISCORD_PROFILE.exec(value)?.[1] || (DISCORD_ID.test(value) ? value : null);
  const id = explicitId || (DISCORD_NAME.test(value) ? ownerUid : null);
  const label = safeText(value, 64);
  return typeof id === "string" && DISCORD_ID.test(id)
    ? `[${label}](https://discord.com/users/${id})`
    : label;
}

function buildMarketplaceEmbed(listing) {
  if (
    !listing ||
    !Object.hasOwn(LISTING_TYPES, listing.type) ||
    !Number.isSafeInteger(listing.createdAt) ||
    listing.createdAt <= 0 ||
    listing.createdAt > 8.64e15
  ) {
    return null;
  }
  const items = Object.values(listing.items || {})
    .filter((item) => typeof item?.name === "string" && item.name.trim())
    .slice(0, 10);
  if (!items.length) return null;

  const categories = new Set(items.map(itemCategory));
  const styles = items.map(itemStyle);
  const sameStyle = styles.every((style) => style === styles[0]);
  const category = categories.size === 1 ? itemCategory(items[0]) : "other";
  const [emoji, color] = sameStyle ? styles[0] : CATEGORY_STYLES[category];
  const singleItem = items.length === 1;
  const title = singleItem ? formatItem(items[0]) : `${items.length} items`;
  const lines = singleItem
    ? []
    : items.map((item, index) => `${styles[index][0]} ${formatItem(item)}`);
  const { label, dealLabel } = LISTING_TYPES[listing.type];
  const deal =
    listing.type === "trade"
      ? safeText(listing.tradeTerms, 500) || "Open to offers"
      : formatPrice(listing.price);
  lines.push(`**${dealLabel}** · ${deal}`);
  const note = safeText(listing.description, 800);
  if (note) lines.push("", note);
  const description = lines.join("\n");

  const embed = new EmbedBuilder()
    .setTitle(`${emoji} ${label} · ${title}`)
    .setURL(MARKETPLACE_URL)
    .setColor(color)
    .setDescription(
      description.length > DESCRIPTION_LIMIT
        ? description.slice(0, DESCRIPTION_LIMIT - 1) + "…"
        : description,
    )
    .setTimestamp(new Date(listing.createdAt));

  const contacts = [
    ["Nickname", safeText(listing.contacts?.game, 64)],
    [
      "Discord",
      formatDiscordContact(listing.contacts?.discord, listing.ownerUid),
    ],
    ["Telegram", safeText(listing.contacts?.telegram, 64)],
  ].filter(([, value]) => value);
  if (contacts.length) {
    embed.addFields({
      name: "📇 Contacts",
      value: contacts
        .map(([label, value]) => `**${label}** · ${value}`)
        .join("\n"),
    });
  }
  return embed;
}

module.exports = { buildMarketplaceEmbed };
