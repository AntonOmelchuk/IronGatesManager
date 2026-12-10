const ADENA_PER_GB = 500_000_000n;
const adenaFormatter = new Intl.NumberFormat("en", {
  maximumFractionDigits: 6,
  useGrouping: false,
});

function normalizePrice(price) {
  if (
    price?.mode !== "fixed" ||
    !Number.isSafeInteger(price.amount) ||
    price.amount < 1 ||
    (price.currency !== "Adena" && price.currency !== "GB")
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
  const amount = BigInt(price.amount);
  return price.currency === "GB" ? amount * ADENA_PER_GB : amount;
}

function isPriceReduction(previous, current) {
  return Boolean(previous && current && adenaAmount(current) < adenaAmount(previous));
}

module.exports = { normalizePrice, formatPrice, samePrice, isPriceReduction };
