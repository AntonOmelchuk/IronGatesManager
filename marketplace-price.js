const ADENA_PER_GB = 500_000_000n;
const adenaFormatter = new Intl.NumberFormat("en", {
  maximumFractionDigits: 6,
  useGrouping: false,
});

function normalizePrice(price) {
  if (
    price?.mode !== "fixed" ||
    !(price.currency === "Adena"
      ? Number.isSafeInteger(price.amount) && price.amount >= 1
      : price.currency === "GB" && Number.isFinite(price.amount) &&
        price.amount >= 0.01 && price.amount <= Number.MAX_SAFE_INTEGER)
  ) {
    return null;
  }
  return { currency: price.currency, amount: price.amount };
}

function formatPrice(price) {
  if (!price) return "Offers";
  if (price.currency === "Adena") {
    return `${adenaFormatter.format(price.amount / 1_000_000)}KK Adena`;
  }
  return `${price.amount} GB`;
}

function samePrice(previous, current) {
  return previous?.currency === current?.currency && previous?.amount === current?.amount;
}

function adenaAmount(price) {
  if (price.currency === "Adena") return BigInt(price.amount);
  const [whole, fraction = "0"] = String(price.amount).split(".");
  return BigInt(whole) * ADENA_PER_GB + BigInt(fraction) * ADENA_PER_GB / (10n ** BigInt(fraction.length));
}

function isPriceReduction(previous, current) {
  return Boolean(previous && current && adenaAmount(current) < adenaAmount(previous));
}

module.exports = { normalizePrice, formatPrice, samePrice, isPriceReduction };
