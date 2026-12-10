const { REST, Routes } = require("discord.js");
const commands = require("./commands");

async function registerCommands() {
  const rest = new REST({ version: "10" }).setToken(process.env.DISCORD_TOKEN);
  await rest.put(Routes.applicationCommands(process.env.CLIENT_ID), { body: commands });
  console.log("✅ Slash commands successfully registered!");
}

if (require.main === module) {
  require("dotenv").config();
  registerCommands().catch((error) => {
    console.error("❌ Error registering commands:", error);
    process.exitCode = 1;
  });
}

module.exports = { registerCommands };
