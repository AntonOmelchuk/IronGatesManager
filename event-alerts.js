const { EmbedBuilder, escapeMarkdown } = require("discord.js");
const { EVENT_EMOJIS, EPIC_COLORS } = require("./event-style");

const QUEEN_ANT_NAME = /\b(?:queen(?:[\s-]*ant)?|qa|aq|ant)\b/i;

function getEventEmoji(title = "", type = "") {
  const text = `${title} ${type}`.toLowerCase();

  if (QUEEN_ANT_NAME.test(text.replaceAll("_", " ")))
    return EVENT_EMOJIS.qa;
  if (text.includes("core")) return EVENT_EMOJIS.core;
  if (text.includes("orfen")) return EVENT_EMOJIS.orfen;
  if (text.includes("zaken")) return EVENT_EMOJIS.zaken;
  if (text.includes("tezza") || text.includes("frintezza"))
    return EVENT_EMOJIS.tezza;
  if (text.includes("baium")) return EVENT_EMOJIS.baium;
  if (text.includes("antharas")) return EVENT_EMOJIS.antharas;
  if (text.includes("valakas")) return EVENT_EMOJIS.valakas;
  if (text.includes("siege")) return EVENT_EMOJIS.siege;
  if (text.includes("ch") || text.includes("hall")) return EVENT_EMOJIS.ch;
  if (text.includes("mtb")) return EVENT_EMOJIS.mtb;
  if (text.includes("ctb")) return EVENT_EMOJIS.ctb;
  if (text.includes("ebc") || text.includes("dragon")) return EVENT_EMOJIS.ebc;
  if (text.includes("dm") || text.includes("deathmatch"))
    return EVENT_EMOJIS.dm;

  return "🛡️";
}

function getEventColor(title = "", type = "") {
  const text = `${title} ${type}`.toLowerCase();

  if (QUEEN_ANT_NAME.test(text.replaceAll("_", " ")))
    return EPIC_COLORS.QueenAnt;
  if (text.includes("orfen")) return EPIC_COLORS.Orfen;
  if (text.includes("core")) return EPIC_COLORS.Core;
  if (text.includes("zaken")) return EPIC_COLORS.Zaken;
  if (text.includes("baium")) return EPIC_COLORS.Baium;
  if (text.includes("tezza") || text.includes("frintezza"))
    return EPIC_COLORS.Frintezza;
  if (text.includes("valakas")) return EPIC_COLORS.Valakas;
  if (text.includes("antharas")) return EPIC_COLORS.Antharas;

  return "#F59E0B";
}

const CASTLES = new Set([
  "gludio", "dion", "giran", "oren", "aden", "innadril", "goddard", "rune", "schuttgart",
]);

function castleThumbnail(event) {
  if (event.type !== "siege") return null;
  const name = event.title.trim().toLowerCase()
    .replace(/^siege(?:\s*:\s*|\s+)/, "")
    .replace(/^castle\s+/, "")
    .replace(/\s+castle$/, "");
  return CASTLES.has(name)
    ? `https://pub-198cc158f5564f2b939d81cfb73add34.r2.dev/castles/${name}.webp`
    : null;
}

function minutesUTC(value) {
  if (typeof value !== "string" || !/^([01]?\d|2[0-3]):[0-5]\d$/.test(value)) return null;
  const [hour, minute] = value.split(":").map(Number);
  return hour * 60 + minute;
}

async function readPrimeTime(db) {
  for (const path of ["regroups/prime_time", "prime_time"]) {
    const config = (await db.ref(path).once("value")).val();
    if (minutesUTC(config?.from) !== null && minutesUTC(config?.to) !== null) return config;
  }
  return { from: "07:00", to: "23:00" };
}

function isEventInPrimeTime(timestampMs, config) {
  const start = minutesUTC(config?.from);
  const end = minutesUTC(config?.to);
  if (start === null || end === null) return true;
  const date = new Date(timestampMs);
  const value = date.getUTCHours() * 60 + date.getUTCMinutes();
  return start <= end ? value >= start && value < end : value >= start || value < end;
}

function parseEvent(id, data, now = Date.now(), overrideMs) {
  if (!data) return null;
  const hall = data.category === "ch" || data.type === "ch";
  const minutes = minutesUTC(data.time);
  const raw = data.respawnTimestamp || data.timestamp || data.date || data.time;
  let timestampMs = overrideMs;
  if (timestampMs === undefined) {
    if (hall && /^[0-6]$/.test(data.day) && minutes !== null) {
      const next = new Date(now);
      next.setUTCDate(next.getUTCDate() + ((Number(data.day) - next.getUTCDay() + 7) % 7));
      next.setUTCHours(0, minutes, 0, 0);
      if (next.getTime() <= now) next.setUTCDate(next.getUTCDate() + 7);
      timestampMs = next.getTime();
    } else {
      timestampMs = Number(raw);
      if (Number.isNaN(timestampMs)) timestampMs = Date.parse(raw);
      else if (timestampMs < 1e10) timestampMs *= 1000;
    }
  }
  if (!Number.isFinite(timestampMs) || timestampMs <= 0) return null;
  const name = data.event || data.title || data.name || data.eventName || id;
  return {
    id, timestampMs,
    title: String(name).trim().replace(/^siege\s*:\s*/i, "Siege "),
    type: hall ? "ch" : data.category === "siege" ? "siege" : data.type || data.category || "",
    location: hall && typeof data.location === "string" ? data.location.trim().slice(0, 240) : "",
  };
}

function shorten(text, max) {
  return text.length <= max ? text : text.slice(0, max - 1).replace(/[\uD800-\uDBFF]$/, "") + "…";
}

function buildGroupedEventEmbed(eventsGroup, customHeaderPrefix, primeConfig) {
  const primaryEvent = eventsGroup[0];
  const now = Date.now();
  const unixSeconds = Math.floor(primaryEvent.timestampMs / 1000);

  const totalSeconds = Math.max(
    0,
    Math.floor((primaryEvent.timestampMs - now) / 1000),
  );
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);

  const timeParts = [];
  if (days > 0) timeParts.push(`${days}d`);
  if (hours > 0 || days > 0) timeParts.push(`${hours}h`);
  timeParts.push(`${minutes}m`);

  const exactCountdown = timeParts.join(" ");
  const emoji = getEventEmoji(primaryEvent.title, primaryEvent.type);
  const color = getEventColor(primaryEvent.title, primaryEvent.type);

  const suffix = isEventInPrimeTime(primaryEvent.timestampMs, primeConfig) ? "" : " 🔴 (Out prime)";
  const names = eventsGroup.map((event) => event.title).join(", ");
  const title = shorten(`${emoji} ${customHeaderPrefix}: ${names}`, 256 - suffix.length) + suffix;
  const embed = new EmbedBuilder()
    .setColor(color)
    .setTitle(title)
    .addFields(
      {
        name: "⏰ Start Time",
        value: `<t:${unixSeconds}:F>`,
        inline: true,
      },
      {
        name: "⏳ Countdown",
        value: `**${exactCountdown}** (<t:${unixSeconds}:R>)`,
        inline: true,
      },
    )
    .setTimestamp();

  // A shared card must not imply that all simultaneous events are at one castle.
  const thumbnail = eventsGroup.length === 1 ? castleThumbnail(primaryEvent) : null;
  if (thumbnail) embed.setThumbnail(thumbnail);

  const locations = eventsGroup.filter((event) => event.location).map((event) => {
    const label = eventsGroup.length > 1 ? `**${escapeMarkdown(event.title)}** · ` : "";
    return label + escapeMarkdown(event.location);
  });
  if (locations.length) {
    embed.addFields({ name: "📍 Location", value: shorten(locations.join("\n"), 1024) });
  }
  return embed;
}

module.exports = { buildGroupedEventEmbed, isEventInPrimeTime, parseEvent, readPrimeTime };
