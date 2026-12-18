const {
  Client,
  GatewayIntentBits,
  EmbedBuilder,
  MessageFlags,
  ChannelType,
  PermissionFlagsBits,
} = require("discord.js");
const admin = require("firebase-admin");
const { registerCommands } = require("./deploy-commands");
const { EVENT_EMOJIS, EPIC_COLORS } = require("./event-style");
const { handleMarketplaceCommand, startMarketplaceDelivery } = require("./marketplace");
require("dotenv").config();

let serviceAccount;

if (process.env.FIREBASE_SERVICE_ACCOUNT_BASE64) {
  const decodedJson = Buffer.from(
    process.env.FIREBASE_SERVICE_ACCOUNT_BASE64,
    "base64",
  ).toString("utf-8");
  serviceAccount = JSON.parse(decodedJson);
} else {
  serviceAccount = require("./serviceAccountKey.json");
}

admin.initializeApp({
  credential: admin.credential.cert(serviceAccount),
  databaseURL:
    "https://reborn-5f1dc-default-rtdb.europe-west1.firebasedatabase.app",
});

const db = admin.database();

const MEMBERS_PATH = "iron_gates_members";
const EVENTS_PATH = "regroups/events";
const ALLY_IMAGE_PATH = "images/ally";
const DISCORD_GUILDS_CONFIG_PATH = "discord_settings/guilds";
const PRIME_TIME_PATH = "prime_time";

const LEAD_TIME_MINUTES = 30;

// Deduplication tracker: stores `${guildId}_${eventId}_${timestampMs}`
const sentNotifications = new Set();

// ----------------------------------------------------------------
// DICTIONARIES FOR EVENT STYLING
// ----------------------------------------------------------------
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

// ----------------------------------------------------------------
// PRIME TIME HELPER (UTC+0)
// ----------------------------------------------------------------
function parseTimeToMinutes(timeStr) {
  if (!timeStr || typeof timeStr !== "string") return null;
  const [h, m] = timeStr.split(":").map(Number);
  if (isNaN(h) || isNaN(m)) return null;
  return h * 60 + m;
}

function isEventInPrimeTime(eventTimestampMs, primeConfig) {
  if (!primeConfig || !primeConfig.from || !primeConfig.to) return true;

  const fromMin = parseTimeToMinutes(primeConfig.from);
  const toMin = parseTimeToMinutes(primeConfig.to);
  if (fromMin === null || toMin === null) return true;

  const eventDate = new Date(eventTimestampMs);
  const eventMin = eventDate.getUTCHours() * 60 + eventDate.getUTCMinutes();

  // Normal window within the same UTC day (e.g. 07:00 - 23:00)
  if (fromMin <= toMin) {
    return eventMin >= fromMin && eventMin <= toMin;
  }

  // Overnight window crossing 00:00 UTC (e.g. 18:00 - 02:00)
  return eventMin >= fromMin || eventMin <= toMin;
}

// ----------------------------------------------------------------
// SHARED HELPER: PARSE UPCOMING EVENTS & BUILD EMBED
// ----------------------------------------------------------------
async function getUpcomingEventsList() {
  const ref = db.ref(EVENTS_PATH);
  const snapshot = await ref.once("value");

  if (!snapshot.exists()) {
    return null;
  }

  const now = Date.now();
  const eventsList = [];

  snapshot.forEach((child) => {
    const data = child.val();
    if (!data) return;

    let rawTime =
      data.respawnTimestamp || data.timestamp || data.date || data.time;
    let eventMs = Number(rawTime);

    if (isNaN(eventMs)) {
      eventMs = Date.parse(rawTime);
    } else if (eventMs < 10000000000) {
      eventMs *= 1000;
    }

    if (eventMs && eventMs >= now) {
      eventsList.push({
        id: child.key,
        title:
          data.event ||
          data.title ||
          data.name ||
          data.eventName ||
          child.key ||
          "Event",
        type: data.type || data.category || "",
        timestampMs: eventMs,
      });
    }
  });

  eventsList.sort((a, b) => a.timestampMs - b.timestampMs);
  return eventsList;
}

/**
 * Builds a single Embed for one or multiple simultaneous events.
 */
function buildGroupedEventEmbed(eventsGroup, customHeaderPrefix = "Regroup") {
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

  const joinedTitles = eventsGroup.map((e) => e.title).join(", ");
  let fullTitle = `${emoji} ${customHeaderPrefix}: ${joinedTitles}`;

  // Discord embed title max length is 256 chars
  if (fullTitle.length > 256) {
    fullTitle = `${fullTitle.slice(0, 253)}...`;
  }

  return new EmbedBuilder()
    .setColor(color)
    .setTitle(fullTitle)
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
}

// ----------------------------------------------------------------
// SAFE INTERACTION HELPER
// ----------------------------------------------------------------
async function safeDeferReply(interaction, options = {}) {
  if (interaction.replied || interaction.deferred) return true;

  try {
    await interaction.deferReply(options);
    return true;
  } catch (err) {
    if (err?.code === 10062 || err?.code === 40060) {
      console.warn(
        `⚠️ Interaction ${interaction.id} expired or already acknowledged (${err.code}).`,
      );
      return false;
    }
    throw err;
  }
}

// ----------------------------------------------------------------
// CRON WORKER: CHECK EVENTS EVERY MINUTE FOR 30-MIN AUTO-PING
// ----------------------------------------------------------------
async function checkAndAnnounceUpcomingEvents() {
  if (sentNotifications.size > 5000) {
    sentNotifications.clear();
  }

  try {
    // 1. Collect all configured guilds from Firebase
    const guildConfigs = [];

    const guildsSnap = await db.ref(DISCORD_GUILDS_CONFIG_PATH).once("value");
    if (guildsSnap.exists()) {
      guildsSnap.forEach((child) => {
        const val = child.val();
        if (val && val.channelId) {
          guildConfigs.push({
            guildKey: child.key,
            channelId: val.channelId,
            mode: val.mode || "all",
          });
        }
      });
    }

    if (guildConfigs.length === 0) return; // Alerts are turned OFF everywhere

    // 2. Fetch upcoming events once for all servers
    const eventsList = await getUpcomingEventsList();
    if (!eventsList || eventsList.length === 0) return;

    const now = Date.now();
    const targetLeadMs = LEAD_TIME_MINUTES * 60 * 1000;

    // Filter events that are currently inside the 30-minute trigger window
    const windowEvents = eventsList.filter((event) => {
      const timeUntilEventMs = event.timestampMs - now;
      const diffFromTargetMs = targetLeadMs - timeUntilEventMs;
      return diffFromTargetMs >= -30000 && diffFromTargetMs <= 90000;
    });

    if (windowEvents.length === 0) return;

    // 3. Fetch prime time settings once if at least one guild uses "prime" mode
    let primeConfig = null;
    if (guildConfigs.some((cfg) => cfg.mode === "prime")) {
      const primeSnap = await db.ref(PRIME_TIME_PATH).once("value");
      if (primeSnap.exists()) {
        primeConfig = primeSnap.val();
      }
    }

    // 4. Process and send alerts independently for each configured server
    for (const cfg of guildConfigs) {
      try {
        const dueEvents = [];

        for (const event of windowEvents) {
          const dedupKey = `${cfg.guildKey}_${event.id}_${event.timestampMs}`;
          if (sentNotifications.has(dedupKey)) continue;

          if (
            cfg.mode === "prime" &&
            !isEventInPrimeTime(event.timestampMs, primeConfig)
          ) {
            sentNotifications.add(dedupKey);
            console.log(
              `⏭️ [${cfg.guildKey}] Skipped outside prime time (${primeConfig?.from}-${primeConfig?.to} UTC): ${event.title}`,
            );
            continue;
          }

          dueEvents.push({ event, dedupKey });
        }

        if (dueEvents.length === 0) continue;

        const channel = await client.channels.fetch(cfg.channelId);
        if (!channel || !channel.isTextBased()) {
          console.error(
            `❌ [${cfg.guildKey}] Configured announce channel (${cfg.channelId}) not found or invalid.`,
          );
          continue;
        }

        // Group simultaneous events by timestampMs into a single embed per start time
        const groupedByTime = new Map();
        for (const { event } of dueEvents) {
          const timeKey = event.timestampMs;
          if (!groupedByTime.has(timeKey)) {
            groupedByTime.set(timeKey, []);
          }
          groupedByTime.get(timeKey).push(event);
        }

        const embeds = Array.from(groupedByTime.values())
          .slice(0, 10)
          .map((eventsGroup) => buildGroupedEventEmbed(eventsGroup, "Regroup"));

        await channel.send({
          content: "@everyone",
          embeds,
          allowedMentions: { parse: ["everyone"] },
        });

        for (const { dedupKey, event } of dueEvents) {
          sentNotifications.add(dedupKey);
          console.log(
            `📢 [${channel.guild?.name || cfg.guildKey}] Auto-announced: ${event.title} in #${channel.name}`,
          );
        }
      } catch (guildError) {
        console.error(
          `❌ Error sending alert to guild ${cfg.guildKey} (channel ${cfg.channelId}):`,
          guildError,
        );
      }
    }
  } catch (error) {
    console.error("❌ Error in auto-announcement worker:", error);
  }
}

const client = new Client({
  intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMembers],
});

client.on("error", (error) => {
  console.error("❌ Discord Client error:", error);
});

process.on("unhandledRejection", (reason) => {
  console.error("❌ Unhandled Promise Rejection:", reason);
});

client.once("clientReady", () => {
  console.log(`🤖 The 3rd Side Manager is running as ${client.user.tag}!`);

  startMarketplaceDelivery({ client, db });
  checkAndAnnounceUpcomingEvents();
  setInterval(checkAndAnnounceUpcomingEvents, 60 * 1000);
});

client.on("interactionCreate", async (interaction) => {
  if (!interaction.isChatInputCommand()) return;

  const { commandName } = interaction;

  if (commandName === "schedule") {
    if (!await safeDeferReply(interaction, { flags: MessageFlags.Ephemeral })) return;
    if (!interaction.guildId || !interaction.memberPermissions?.has(PermissionFlagsBits.ManageChannels)) {
      return interaction.editReply("You need Manage Channels to configure schedule publishing.");
    }
    const settings = db.ref("discord_settings/schedule").child(interaction.guildId);
    try {
      if (interaction.options.getSubcommand() === "disable") {
        await settings.remove();
        return interaction.editReply("Schedule publishing is disabled for this server.");
      }
      const channel = interaction.channel;
      if (channel?.type !== ChannelType.GuildText || !channel.permissionsFor(client.user)?.has([
        PermissionFlagsBits.ViewChannel,
        PermissionFlagsBits.SendMessages,
        PermissionFlagsBits.AttachFiles,
        PermissionFlagsBits.MentionEveryone,
      ])) {
        return interaction.editReply({
          content: "Use a text channel where I can view, send messages, attach files, and mention @everyone.",
          allowedMentions: { parse: [] },
        });
      }
      await settings.set({ channelId: channel.id });
      return interaction.editReply("Schedule screenshots will be published in this channel.");
    } catch (error) {
      console.error("Schedule channel configuration failed:", error.code || error.name);
      return interaction.editReply("Could not save the schedule channel. Try again later.");
    }
  }

  if (commandName === "marketplace") {
    const ok = await safeDeferReply(interaction, { flags: MessageFlags.Ephemeral });
    if (ok) {
      return handleMarketplaceCommand(interaction, {
        db,
        timestamp: admin.database.ServerValue.TIMESTAMP,
      });
    }
    return;
  }


  // ----------------------------------------------------------------
  // COMMAND /alerts [mode: all | prime | off]
  // ----------------------------------------------------------------
  if (commandName === "alerts") {
    const ok = await safeDeferReply(interaction, {
      flags: MessageFlags.Ephemeral,
    });
    if (!ok) return;

    if (!interaction.guildId) {
      return interaction.editReply({
        content: "❌ This command can only be used inside a Discord server.",
      });
    }

    const mode = interaction.options.getString("mode")
      ?? (interaction.options.getString("state") === "on" ? "all" : "off");

    try {
      const guildConfigRef = db
        .ref(DISCORD_GUILDS_CONFIG_PATH)
        .child(interaction.guildId);

      if (mode === "off") {
        await guildConfigRef.remove();

        return interaction.editReply({
          content:
            "🔕 **Auto-alerts disabled for this server.** Automatic notifications have been stopped.",
        });
      }

      await guildConfigRef.set({
        channelId: interaction.channelId,
        guildId: interaction.guildId,
        guildName: interaction.guild?.name || "Unknown Server",
        mode, // "all" or "prime"
        enabledBy: interaction.user.tag,
        updatedAt: admin.database.ServerValue.TIMESTAMP,
      });

      if (mode === "prime") {
        const primeSnap = await db.ref(PRIME_TIME_PATH).once("value");
        const primeVal = primeSnap.val();
        const primeRangeText =
          primeVal?.from && primeVal?.to
            ? `(\`${primeVal.from} – ${primeVal.to}\` UTC)`
            : "*(configured in database)*";

        return interaction.editReply({
          content: `✅ **Auto-alerts enabled (Prime Time only)!**\n30-minute notifications for events inside Prime Time ${primeRangeText} will be sent to <#${interaction.channelId}>.`,
        });
      }

      return interaction.editReply({
        content: `✅ **Auto-alerts enabled (All Events)!**\n30-minute notifications for all scheduled events will be sent to <#${interaction.channelId}>.`,
      });
    } catch (error) {
      console.error("Error in /alerts:", error);
      await interaction.editReply(
        "❌ An error occurred while updating alert settings.",
      );
    }
  }

  // ----------------------------------------------------------------
  // COMMAND /pvp [count] [target]
  // ----------------------------------------------------------------
  if (commandName === "pvp") {
    const ok = await safeDeferReply(interaction, {
      flags: MessageFlags.Ephemeral,
    });
    if (!ok) return;

    const newPvpCount = interaction.options.getInteger("count");
    const targetUser =
      interaction.options.getUser("target") || interaction.user;
    const targetIdStr = String(targetUser.id);

    try {
      const ref = db.ref(MEMBERS_PATH);
      const snapshot = await ref.once("value");

      if (!snapshot.exists()) {
        return interaction.editReply({
          content: `❌ Path \`${MEMBERS_PATH}\` was not found or is empty. Please check the database path.`,
        });
      }

      let memberKey = null;
      let memberData = null;

      snapshot.forEach((child) => {
        const val = child.val();
        if (val && String(val.discordId) === targetIdStr) {
          memberKey = child.key;
          memberData = val;
        }
      });

      if (!memberKey || !memberData) {
        return interaction.editReply({
          content: `❌ Player <@${targetUser.id}> was not found. Please check if \`discordId\` exists in the database.`,
        });
      }

      const oldPvp = Number(memberData.pvp) || 0;

      await ref.child(memberKey).update({
        pvp: Number(newPvpCount),
        updatedAt: admin.database.ServerValue.TIMESTAMP,
      });

      const diff = newPvpCount - oldPvp;
      const diffFormatted = diff >= 0 ? `+${diff}` : `${diff}`;

      const pvpEmbed = new EmbedBuilder()
        .setColor("#6366F1")
        .setTitle("⚔️ PvP Statistics Update")
        .setDescription(
          `Successfully updated stats for **${memberData.name || targetUser.username}**`,
        )
        .addFields(
          { name: "Before", value: `${oldPvp}`, inline: true },
          { name: "After", value: `${newPvpCount}`, inline: true },
          { name: "Difference", value: diffFormatted, inline: true },
        )
        .setTimestamp();

      await interaction.editReply({ embeds: [pvpEmbed] });
    } catch (error) {
      console.error("Error in /pvp:", error);
      await interaction.editReply(
        "❌ An error occurred while updating the database.",
      );
    }
  }

  // ----------------------------------------------------------------
  // COMMAND /event
  // ----------------------------------------------------------------
  if (commandName === "event") {
    const ok = await safeDeferReply(interaction);
    if (!ok) return;

    try {
      const eventsList = await getUpcomingEventsList();

      if (eventsList === null) {
        return interaction.editReply(`📅 Path \`${EVENTS_PATH}\` is empty.`);
      }

      if (eventsList.length === 0) {
        return interaction.editReply(
          "📅 No upcoming events scheduled at the moment.",
        );
      }

      // Group all upcoming events that share the earliest start timestamp
      const nextTimestamp = eventsList[0].timestampMs;
      const nextEventsGroup = eventsList.filter(
        (e) => e.timestampMs === nextTimestamp,
      );

      const eventEmbed = buildGroupedEventEmbed(
        nextEventsGroup,
        "Next Regroup",
      );

      await interaction.editReply({
        content: "@everyone",
        embeds: [eventEmbed],
        allowedMentions: { parse: ["everyone"] },
      });
    } catch (error) {
      console.error("Error in /event:", error);
      await interaction.editReply("❌ An error occurred while loading events.");
    }
  }

  // ----------------------------------------------------------------
  // COMMAND /top (PvP Leaderboard)
  // ----------------------------------------------------------------
  if (commandName === "top") {
    const ok = await safeDeferReply(interaction);
    if (!ok) return;

    try {
      const ref = db.ref(MEMBERS_PATH);
      const snapshot = await ref.once("value");

      if (!snapshot.exists()) {
        return interaction.editReply(`🏆 Path \`${MEMBERS_PATH}\` is empty.`);
      }

      const membersList = [];
      snapshot.forEach((childSnapshot) => {
        const data = childSnapshot.val();
        if (data) {
          membersList.push({
            name: data.name || "Unknown",
            value: Number(data.pvp) || 0,
          });
        }
      });

      membersList.sort((a, b) => b.value - a.value);

      const top10 = membersList.slice(0, 10);
      const medals = ["🥇", "🥈", "🥉"];
      let leaderboardText = "";

      top10.forEach((member, index) => {
        const icon = medals[index] || `**#${index + 1}**`;
        leaderboardText += `${icon} **${member.name}** — \`${member.value}\` PvP\n`;
      });

      const topEmbed = new EmbedBuilder()
        .setColor("#10B981")
        .setTitle("🏆 Top 10 Iron Gates — PvP Leaderboard")
        .setDescription(leaderboardText || "No data available.")
        .setTimestamp();

      await interaction.editReply({ embeds: [topEmbed] });
    } catch (error) {
      console.error("Error in /top:", error);
      await interaction.editReply(
        "❌ An error occurred while generating the leaderboard.",
      );
    }
  }

  // ----------------------------------------------------------------
  // COMMAND /ally (Alliance Clan List Image)
  // ----------------------------------------------------------------
  if (commandName === "ally") {
    const ok = await safeDeferReply(interaction);
    if (!ok) return;

    try {
      const ref = db.ref(ALLY_IMAGE_PATH);
      const snapshot = await ref.once("value");

      if (!snapshot.exists()) {
        return interaction.editReply(
          `❌ Path \`${ALLY_IMAGE_PATH}\` is empty in database.`,
        );
      }

      const val = snapshot.val();
      const allyImgUrl =
        typeof val === "string" ? val : val?.url || val?.imageUrl || val?.src;

      if (!allyImgUrl) {
        return interaction.editReply(
          "❌ Alliance image URL is invalid or missing in database.",
        );
      }

      const allyEmbed = new EmbedBuilder()
        .setColor("#3B82F6")
        .setTitle("🛡️ Alliance Clan Roster")
        .setImage(allyImgUrl)
        .setTimestamp();

      await interaction.editReply({ embeds: [allyEmbed] });
    } catch (error) {
      console.error("Error in /ally:", error);
      await interaction.editReply(
        "❌ An error occurred while fetching the alliance image.",
      );
    }
  }

  // ----------------------------------------------------------------
  // COMMAND /help
  // ----------------------------------------------------------------
  if (commandName === "help") {
    const ok = await safeDeferReply(interaction, {
      flags: MessageFlags.Ephemeral,
    });
    if (!ok) return;

    const helpEmbed = new EmbedBuilder()
      .setColor("#3B82F6")
      .setTitle("📖 The 3rd Side — Command Guide")
      .setDescription(
        "Welcome! Here is a breakdown of all available slash commands and how to use them.",
      )
      .addFields(
        {
          name: "⚔️ `/pvp [count]`",
          value:
            "Update PvP score in the database.\n" +
            "• `count` *(required)*: Your new total PvP count.",
        },
        {
          name: "🛡️ `/event`",
          value:
            "Displays the next scheduled clan event or epic boss spawn along with an exact real-time countdown.",
        },
        {
          name: "🔔 `/alerts [all | prime | off]`",
          value:
            "Configure 30-minute auto-alerts in the current channel: all events, Prime Time only, or off *(Admins/Mods only)*.",
        },
        {
          name: "🛒 `/marketplace`",
          value: "Subscribe a channel to new marketplace listings, check its status, or unsubscribe *(Admins/Mods only)*.",
        },
        {
          name: "📸 `/schedule`",
          value:
            "Manage where website schedule screenshots are posted *(Manage Channels required)*.\n" +
            "• `/schedule set-channel`: Use the current channel. Screenshots include an @everyone mention.\n" +
            "• `/schedule disable`: Stop website screenshot publishing for this server.",
        },
        {
          name: "🏆 `/top`",
          value: "Shows the Top 10 PvP leaderboard of Iron Gates clan members.",
        },
        {
          name: "🤝 `/ally`",
          value:
            "Displays the current alliance structure and clan roster image.",
        },
        {
          name: "❓ `/help`",
          value: "Shows this help menu and user guide.",
        },
      )
      .setFooter({ text: "Iron Gates Manager • Guild Assistance" })
      .setTimestamp();

    await interaction.editReply({ embeds: [helpEmbed] });
  }
});

client.login(process.env.DISCORD_TOKEN);

registerCommands().catch((error) => console.error("❌ Error registering commands:", error));
