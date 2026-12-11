const { PermissionFlagsBits, SlashCommandBuilder } = require("discord.js");
const { marketplaceCommand } = require("./marketplace");

const commands = [
  marketplaceCommand,
  new SlashCommandBuilder()
    .setName("schedule")
    .setDescription("Configure alliance schedule screenshots")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageChannels)
    .addSubcommand((command) =>
      command.setName("set-channel").setDescription("Use this text channel for screenshots"),
    )
    .addSubcommand((command) =>
      command.setName("disable").setDescription("Turn off website screenshot publishing"),
    ),
  new SlashCommandBuilder()
    .setName("alerts")
    .setDescription("Configure 30-minute event alerts in this channel")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageChannels)
    .addStringOption((option) =>
      option
        .setName("mode")
        .setDescription("Choose alert mode")
        .setRequired(true)
        .addChoices(
          { name: "ON (All events)", value: "all" },
          { name: "ON (Prime Time only)", value: "prime" },
          { name: "OFF (Disable alerts)", value: "off" },
        ),
    ),
  new SlashCommandBuilder()
    .setName("pvp")
    .setDescription("Update PvP count for a player")
    .addIntegerOption((option) =>
      option
        .setName("count")
        .setDescription("New PvP count")
        .setRequired(true)
        .setMinValue(0),
    ),
  new SlashCommandBuilder()
    .setName("event")
    .setDescription("Show the next upcoming event or boss spawn"),
  new SlashCommandBuilder()
    .setName("top")
    .setDescription("Show Iron Gates PvP leaderboard"),
  new SlashCommandBuilder()
    .setName("ally")
    .setDescription("Show current alliance roster image"),
  new SlashCommandBuilder()
    .setName("help")
    .setDescription("Display available commands and quick guide"),
].map((command) => command.toJSON());

module.exports = commands;
