const { createHash, randomUUID } = require("node:crypto");
const {
  ChannelType,
  InteractionContextType,
  PermissionFlagsBits,
  RESTJSONErrorCodes,
  SlashCommandBuilder,
} = require("discord.js");
const { buildMarketplaceEmbed } = require("./marketplace-embed");
const { isPriceReduction, normalizePrice, samePrice } = require("./marketplace-price");

const LISTINGS_PATH = "marketplaceListings";
const SUBSCRIPTIONS_PATH = "discord_settings/marketplace";
const RETRY_MS = 30_000;
const MAX_BATCH = 10;
const CHANNEL_TYPES = [ChannelType.GuildText, ChannelType.GuildAnnouncement];
const REQUIRED_PERMISSIONS = [
  [PermissionFlagsBits.ViewChannel, "View Channel"],
  [PermissionFlagsBits.SendMessages, "Send Messages"],
  [PermissionFlagsBits.EmbedLinks, "Embed Links"],
];

const marketplaceCommand = new SlashCommandBuilder()
  .setName("marketplace")
  .setDescription("Configure new listing notifications from the alliance marketplace")
  .setContexts(InteractionContextType.Guild)
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageChannels)
  .addSubcommand((command) => command
    .setName("subscribe")
    .setDescription("Send new marketplace listings to a channel")
    .addChannelOption((option) => option
      .setName("channel")
      .setDescription("Channel to receive new listings")
      .addChannelTypes(...CHANNEL_TYPES)
      .setRequired(true)))
  .addSubcommand((command) => command
    .setName("status")
    .setDescription("Show the marketplace subscription for this server"))
  .addSubcommand((command) => command
    .setName("unsubscribe")
    .setDescription("Turn off marketplace notifications for this server"));

function isMarketplaceChannel(channel, guildId) {
  return channel?.guildId === guildId && CHANNEL_TYPES.includes(channel.type);
}

function missingBotPermissions(channel, botId) {
  const permissions = channel.permissionsFor?.(botId);
  return REQUIRED_PERMISSIONS.filter(([flag]) => !permissions?.has(flag)).map(([, label]) => label);
}

async function resolveSubscriptionChannel(interaction, channelId) {
  try {
    return { channel: await interaction.client.channels.fetch(channelId, { force: true }) };
  } catch (error) {
    if (error.code === RESTJSONErrorCodes.MissingAccess || error.code === RESTJSONErrorCodes.MissingPermissions) {
      return {
        problem: `The bot cannot access <#${channelId}>. In **Edit Channel → Permissions**, give the bot role ` +
          "**View Channel**, **Send Messages**, and **Embed Links**, then run `/marketplace subscribe` again.",
      };
    }
    if (error.code === RESTJSONErrorCodes.UnknownChannel) {
      return { problem: "That channel is no longer available. Choose another text or announcement channel." };
    }
    throw error;
  }
}

async function handleMarketplaceCommand(interaction, { db, timestamp }) {
  if (!interaction.guildId || !interaction.memberPermissions?.has(PermissionFlagsBits.ManageChannels)) {
    return interaction.editReply("You need the Manage Channels permission to configure the marketplace feed.");
  }

  const ref = db.ref(SUBSCRIPTIONS_PATH).child(interaction.guildId);
  const action = interaction.options.getSubcommand();
  try {
    if (action === "subscribe") {
      const selected = interaction.options.getChannel("channel", true);
      const { channel, problem } = await resolveSubscriptionChannel(interaction, selected.id);
      if (problem) return interaction.editReply(problem);
      if (!isMarketplaceChannel(channel, interaction.guildId)) {
        return interaction.editReply("Choose a text or announcement channel in this server.");
      }
      const missing = missingBotPermissions(channel, interaction.client.user.id);
      if (missing.length) {
        return interaction.editReply(
          `Give the bot role **${missing.join("**, **")}** in <#${channel.id}> and run ` +
          "`/marketplace subscribe` again.",
        );
      }
      if (!channel.permissionsFor(interaction.user.id)?.has(PermissionFlagsBits.ViewChannel)) {
        return interaction.editReply("Choose a channel you can view.");
      }
      await ref.transaction((current) => {
        if (current?.channelId === channel.id) return;
        return { channelId: channel.id, subscriptionId: randomUUID(), enabledAt: timestamp };
      });
      return interaction.editReply(`New marketplace listings will be sent to <#${channel.id}>.`);
    }
    if (action === "unsubscribe") {
      await ref.remove();
      return interaction.editReply("Marketplace notifications are off for this server.");
    }
    const current = (await ref.get()).val();
    return interaction.editReply(current?.channelId
      ? `Marketplace notifications go to <#${current.channelId}>.`
      : "Marketplace notifications are off for this server.");
  } catch (error) {
    console.error("Marketplace subscription update failed:", error.code || error.name);
    return interaction.editReply("Could not update the marketplace subscription. Try again.");
  }
}

function shouldSend(subscription, listing) {
  if (!subscription || !Number.isSafeInteger(subscription.enabledAt) || listing.createdAt <= subscription.enabledAt) {
    return false;
  }
  const cursor = subscription.cursor;
  return !cursor || listing.createdAt > cursor.createdAt ||
    (listing.createdAt === cursor.createdAt && !cursor.listingIds.includes(listing.id));
}

function advanceCursor(subscription, listing) {
  const previous = subscription.cursor;
  const ids = previous?.createdAt === listing.createdAt ? previous.listingIds : [];
  return { ...subscription, cursor: { createdAt: listing.createdAt, listingIds: [...ids, listing.id] } };
}

function shouldEdit(subscription, listing) {
  const post = subscription.posts?.[listing.id];
  return Boolean(post?.messageId && listing.updatedAt >= post.updatedAt &&
    (post.type !== listing.type || !samePrice(post.price, listing.price)));
}

function recordPost(subscription, listing, messageId) {
  const { price, type, updatedAt } = listing;
  return {
    ...subscription,
    posts: { ...subscription.posts, [listing.id]: { messageId, price, type, updatedAt } },
  };
}

function updateSubscription(ref, subscriptionId, update) {
  return ref.transaction((latest) => {
    // A cold SDK cache can supply null first. Compare that value with the server before deciding.
    if (latest === null) return null;
    if (latest?.subscriptionId === subscriptionId) return update(latest);
  });
}

function forgetPost(ref, subscriptionId, listingId, messageId) {
  return updateSubscription(ref, subscriptionId, (latest) => {
    if (latest.posts?.[listingId]?.messageId !== messageId) return;
    const posts = { ...latest.posts };
    delete posts[listingId];
    return { ...latest, posts };
  });
}

async function deleteMarketplacePost(db, channel, ref, subscriptionId, listingId) {
  const current = (await ref.get()).val();
  const messageId = current?.posts?.[listingId]?.messageId;
  if (current?.subscriptionId !== subscriptionId || !messageId) return;
  // A listing can be absent from the rendered snapshot if its data is invalid.
  if ((await db.ref(LISTINGS_PATH).child(listingId).get()).exists()) return;
  try {
    await channel.messages.delete(messageId);
  } catch (error) {
    if (error.code !== RESTJSONErrorCodes.UnknownMessage) throw error;
  }
  await forgetPost(ref, subscriptionId, listingId, messageId);
}

async function editMarketplacePost(channel, ref, subscription, listing) {
  const post = subscription.posts[listing.id];
  const reducedFrom = listing.type === "sell" && post.type === "sell" && isPriceReduction(post.price, listing.price)
    ? post.price : undefined;
  try {
    await channel.messages.edit(post.messageId, {
      embeds: [buildMarketplaceEmbed(listing.record, reducedFrom)],
      allowedMentions: { parse: [] },
    });
  } catch (error) {
    if (error.code !== RESTJSONErrorCodes.UnknownMessage) throw error;
    await forgetPost(ref, subscription.subscriptionId, listing.id, post.messageId);
    return;
  }
  await updateSubscription(ref, subscription.subscriptionId, (latest) => {
    if (latest.posts?.[listing.id]?.messageId === post.messageId && shouldEdit(latest, listing)) {
      return recordPost(latest, listing, post.messageId);
    }
  });
}

function listAnnouncements(records) {
  return Object.entries(records || {}).flatMap(([id, listing]) => {
    const embed = buildMarketplaceEmbed(listing);
    if (!embed) return [];
    const { createdAt, type } = listing;
    const updatedAt = Number.isSafeInteger(listing.updatedAt) ? listing.updatedAt : createdAt;
    return [{
      id, createdAt, updatedAt, type, embed, record: listing,
      price: type === "trade" ? null : normalizePrice(listing.price),
    }];
  }).sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id));
}

async function deliverMarketplaceListings({ client, db, announcements }) {
  const subscriptions = db.ref(SUBSCRIPTIONS_PATH);
  const records = (await subscriptions.get()).val() || {};
  const activeIds = new Set(announcements.map(({ id }) => id));
  await Promise.all(Object.entries(records).map(async ([guildId, subscription]) => {
    if (!subscription?.channelId || !subscription.subscriptionId) return;
    const pending = announcements.filter((listing) => shouldSend(subscription, listing)).slice(0, MAX_BATCH);
    const edits = announcements.filter((listing) => shouldEdit(subscription, listing)).slice(0, MAX_BATCH);
    const removed = Object.keys(subscription.posts || {}).filter((id) => !activeIds.has(id)).slice(0, MAX_BATCH);
    if (!pending.length && !edits.length && !removed.length) return;

    try {
      const ref = subscriptions.child(guildId);
      const channel = await client.channels.fetch(subscription.channelId, { force: true });
      if (!isMarketplaceChannel(channel, guildId)) return;
      for (const id of removed) {
        try {
          await deleteMarketplacePost(db, channel, ref, subscription.subscriptionId, id);
        } catch (error) {
          console.error(`Marketplace removal failed for guild ${guildId}, lot ${id}:`, error.code || error.name);
        }
      }
      if (!pending.length && !edits.length) return;
      if (missingBotPermissions(channel, client.user.id).length) {
        console.warn(`Marketplace channel ${subscription.channelId} cannot receive embeds.`);
        return;
      }
      for (const listing of pending) {
        const current = (await ref.get()).val();
        if (current?.subscriptionId !== subscription.subscriptionId) return;
        if (!shouldSend(current, listing)) continue;
        const nonce = createHash("sha256").update(`${channel.id}:${listing.id}`).digest("hex").slice(0, 24);
        const message = await channel.send({
          embeds: [listing.embed],
          allowedMentions: { parse: [] },
          nonce,
          enforceNonce: true,
        });
        // Discord can return the first message for a retried nonce after the listing has changed.
        const deliveredDescription = message.embeds?.[0]?.description;
        if (deliveredDescription && deliveredDescription !== listing.embed.data.description) {
          await channel.messages.edit(message.id, { embeds: [listing.embed], allowedMentions: { parse: [] } });
        }
        await updateSubscription(ref, subscription.subscriptionId, (latest) => {
          if (shouldSend(latest, listing)) {
            return recordPost(advanceCursor(latest, listing), listing, message.id);
          }
        });
      }
      for (const listing of edits) {
        const current = (await ref.get()).val();
        if (current?.subscriptionId !== subscription.subscriptionId) return;
        if (shouldEdit(current, listing)) await editMarketplacePost(channel, ref, current, listing);
      }
    } catch (error) {
      console.error(`Marketplace delivery failed for guild ${guildId}:`, error.code || error.name);
    }
  }));
}

function startMarketplaceDelivery({ client, db }) {
  const listings = db.ref(LISTINGS_PATH);
  let announcements;
  let pending = false;
  let running = false;

  async function deliver() {
    if (!announcements) return;
    if (running) {
      pending = true;
      return;
    }
    running = true;
    try {
      do {
        pending = false;
        await deliverMarketplaceListings({ client, db, announcements });
      } while (pending);
    } catch (error) {
      console.error("Marketplace feed failed:", error.code || error.name);
    } finally {
      running = false;
    }
  }

  listings.on("value", (snapshot) => {
    announcements = listAnnouncements(snapshot.val());
    void deliver();
  }, (error) => console.error("Could not read marketplace listings:", error.code || error.name));
  setInterval(deliver, RETRY_MS);
}

module.exports = {
  deliverMarketplaceListings,
  handleMarketplaceCommand,
  listAnnouncements,
  marketplaceCommand,
  startMarketplaceDelivery,
};
