const { EmbedBuilder, escapeMarkdown } = require("discord.js");
const { EVENT_EMOJIS, EPIC_COLORS } = require("./event-style");

const MARKETPLACE_URL = "https://iron-gates.vercel.app/alliance/marketplace";
const LISTING_TYPES = { sell: "Sell", buy: "Buy", trade: "Trade" };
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
  const text = trimmed.length > limit ? trimmed.slice(0, limit - 1) + "…" : trimmed;
  return escapeMarkdown(text.replace(/<(?=[@#])/g, "<\u200b").replace(/@(everyone|here)\b/gi, "@\u200b$1"));
}

function itemCategory(item) {
  return Object.hasOwn(CATEGORY_STYLES, item.category) ? item.category : "other";
}

function itemStyle(item) {
  const category = itemCategory(item);
  if (category === "epic") {
    if (Object.hasOwn(EPIC_STYLES, item.catalogId)) return EPIC_STYLES[item.catalogId];
    const epic = EPIC_NAMES.find(([pattern]) => pattern.test(item.name));
    if (epic) return EPIC_STYLES[epic[1]];
  }
  return CATEGORY_STYLES[category];
}

function formatPrice(price) {
  const amount = price?.amount;
  if (price?.mode !== "fixed" || !Number.isSafeInteger(amount) || amount < 1) return "Negotiable";
  if (price.currency === "Adena") return `${adenaFormatter.format(amount / 1_000_000)}KK Adena`;
  if (price.currency === "GB") return `${amount} GB`;
  return "Negotiable";
}

function buildMarketplaceEmbed(listing) {
  if (!listing || !Object.hasOwn(LISTING_TYPES, listing.type) ||
      !Number.isSafeInteger(listing.createdAt) || listing.createdAt <= 0 || listing.createdAt > 8.64e15) {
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
  const title = items.length === 1 ? safeText(items[0].name.replace(/\s+/g, " "), 100) : `${items.length} items`;
  const lines = items.map((item, index) => {
    const quantity = Number.isInteger(item.quantity) && item.quantity > 1 && item.quantity <= 9999
      ? ` ×${item.quantity}` : "";
    const enchant = Number.isInteger(item.enchant) && item.enchant >= 0 && item.enchant <= 16
      ? ` +${item.enchant}` : "";
    return `${styles[index][0]} ${safeText(item.name.replace(/\s+/g, " "), 100)}${enchant}${quantity}`;
  });
  const note = safeText(listing.description, 800);
  if (note) lines.push("", note);

  const isTrade = listing.type === "trade";
  const embed = new EmbedBuilder()
    .setTitle(`${emoji} ${LISTING_TYPES[listing.type]} · ${title}`)
    .setURL(MARKETPLACE_URL)
    .setColor(color)
    .setDescription(lines.join("\n"))
    .setTimestamp(new Date(listing.createdAt))
    .addFields({
      name: isTrade ? "Looking for" : listing.type === "buy" ? "Budget" : "Lot price",
      value: isTrade ? safeText(listing.tradeTerms, 500) || "Open to offers" : formatPrice(listing.price),
    });

  const contacts = [
    ["Nickname", listing.contacts?.game],
    ["Discord", listing.contacts?.discord],
    ["Telegram", listing.contacts?.telegram],
  ].map(([label, value]) => [label, safeText(value, 64)]).filter(([, value]) => value);
  if (contacts.length) {
    embed.addFields({ name: "Contacts", value: contacts.map(([label, value]) => `**${label}** · ${value}`).join("\n") });
  }
  return embed;
}

module.exports = { buildMarketplaceEmbed };
