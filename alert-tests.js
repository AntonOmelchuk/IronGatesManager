const { clanPvpEvent } = require("./clan-pvp");
const { buildGroupedEventEmbed, parseEvent, readPrimeTime } = require("./event-alerts");

const MAX_AGE_MS = 30000;
const COOLDOWN_MS = 5000;

async function sendAlertTest({ db, client, snapshot, recent, now = Date.now() }) {
  const uid = snapshot.key;
  const request = snapshot.child("botAlertTest").val();
  if (!/^\d{15,20}$/.test(uid) || snapshot.child("role").val() !== "ADMIN" ||
      request?.status !== "pending" || typeof request.id !== "string") return;

  const testRef = snapshot.ref.child("botAlertTest");
  // Claim the current ID before delivery, including when two workers see the same request.
  const claim = await testRef.transaction((current) => {
    if (current === null) return null;
    if (current.id !== request.id || current.status !== "pending") return;
    return { ...current, status: "sending" };
  });
  if (!claim.committed || !claim.snapshot.val()) return;
  const { eventKey, createdAt, startMs } = claim.snapshot.val();
  let status = "failed";
  try {
    if (!Number.isSafeInteger(createdAt) || now - createdAt > MAX_AGE_MS || createdAt > now + 5000) {
      status = "expired";
    } else if (now - (recent.get(uid) ?? 0) < COOLDOWN_MS) {
      status = "cooldown";
    } else if (typeof eventKey === "string" && eventKey && !/[.#$/[\]]/u.test(eventKey) &&
        Number.isSafeInteger(startMs) && startMs > now && startMs <= now + 366 * 86400000) {
      const [role, data, prime] = await Promise.all([
        snapshot.ref.child("role").once("value"),
        eventKey === "clan-pvp" ? null : db.ref("regroups/events").child(eventKey).once("value"),
        readPrimeTime(db),
      ]);
      const event = eventKey === "clan-pvp" ? clanPvpEvent(startMs) : parseEvent(eventKey, data.val(), now, startMs);
      if (role.val() === "ADMIN" && event) {
        recent.set(uid, now);
        const embed = buildGroupedEventEmbed([event], "Regroup", prime);
        embed.setAuthor({ name: "🧪 TEST" });
        const recipient = await client.users.fetch(uid);
        await recipient.send({ embeds: [embed], allowedMentions: { parse: [] } });
        status = "sent";
      }
    }
  } catch (error) {
    console.warn("Alert test failed:", error.code || error.name);
  }
  await testRef.transaction((current) => {
    if (current === null) return null;
    if (current.id !== request.id || current.status !== "sending") return;
    return { id: request.id, status, createdAt };
  });
}

function startAlertTests({ client, db }) {
  const recent = new Map();
  const admins = db.ref("users").orderByChild("role").equalTo("ADMIN");
  const logError = (error) => console.error("Alert test listener:", error.code || error.name);
  const processRequest = (snapshot) => sendAlertTest({ client, db, snapshot, recent }).catch(logError);
  admins.on("child_added", processRequest, logError);
  admins.on("child_changed", processRequest, logError);
}

module.exports = { sendAlertTest, startAlertTests };
