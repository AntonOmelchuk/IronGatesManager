function nextClanPvp(now, disabled = {}) {
  const start = new Date(now);
  start.setUTCHours(19, 0, 0, 0);
  if (start.getTime() <= now) start.setUTCDate(start.getUTCDate() + 1);
  while (
    start.getUTCDay() === 0 || start.getUTCDay() === 6 ||
    disabled?.[start.toISOString().slice(0, 10)] === true
  ) {
    start.setUTCDate(start.getUTCDate() + 1);
  }
  return clanPvpEvent(start.getTime());
}

function clanPvpEvent(timestampMs) {
  return { id: "clan-pvp", type: "clan-pvp", title: "Clan PVP", timestampMs };
}

// Only automatic alerts consult skips. Never mute simultaneous bosses on a failed read.
async function applyClanPvpSkip(db, events) {
  const pvp = events.find((event) => event.type === "clan-pvp");
  if (!pvp) return events;
  const day = new Date(pvp.timestampMs).toISOString().slice(0, 10);
  try {
    const snapshot = await db.ref(`regroups/clanPvp/skips/${day}`).once("value");
    if (snapshot.val() !== true) return events;
  } catch (error) {
    console.error("Clan PVP skip unavailable, suppressing this check", error);
  }
  return events.filter((event) => event.type !== "clan-pvp");
}

module.exports = { clanPvpEvent, nextClanPvp, applyClanPvpSkip };
