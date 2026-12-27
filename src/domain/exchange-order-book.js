import { normalizeCurrencyCode, toMinorUnits } from "./money.js";
function requiredText(value, label, max = 128) {
  const text = String(value ?? "").trim();
  if (!text || text.length > max) throw new TypeError(`${label} must contain 1\u2013${max} characters.`);
  return text;
}
function timestamp(value, label) {
  const result = value instanceof Date ? value.getTime() : typeof value === "number" ? value : Date.parse(String(value ?? ""));
  if (!Number.isFinite(result)) throw new TypeError(`${label} must be a valid timestamp.`);
  return result;
}
function comparePriority(a, b) {
  const timeDifference = Date.parse(a.createdAt) - Date.parse(b.createdAt);
  if (timeDifference !== 0) return timeDifference;
  return a.id.localeCompare(b.id);
}
function compareBuy(a, b) {
  if (a.limitPriceMinorUnits !== b.limitPriceMinorUnits) {
    return a.limitPriceMinorUnits > b.limitPriceMinorUnits ? -1 : 1;
  }
  return comparePriority(a, b);
}
function compareSell(a, b) {
  if (a.limitPriceMinorUnits !== b.limitPriceMinorUnits) {
    return a.limitPriceMinorUnits < b.limitPriceMinorUnits ? -1 : 1;
  }
  return comparePriority(a, b);
}
function createLimitOrder({
  id,
  marketId,
  ownerId,
  side,
  quoteCurrencyCode,
  limitPriceMinorUnits,
  quantityUnits,
  createdAt = (/* @__PURE__ */ new Date()).toISOString(),
  expiresAt = null
}) {
  if (side !== "buy" && side !== "sell") throw new TypeError("Order side must be buy or sell.");
  const price = toMinorUnits(limitPriceMinorUnits);
  const quantity = toMinorUnits(quantityUnits);
  if (price <= 0n || quantity <= 0n) throw new RangeError("Order price and quantity must be positive.");
  const created = timestamp(createdAt, "Order creation time");
  const expires = expiresAt == null ? null : timestamp(expiresAt, "Order expiry");
  if (expires !== null && expires <= created) throw new RangeError("Order expiry must be after creation.");
  return Object.freeze({
    id: requiredText(id, "Order ID"),
    marketId: requiredText(marketId, "Market ID"),
    ownerId: requiredText(ownerId, "Order owner ID"),
    side,
    quoteCurrencyCode: normalizeCurrencyCode(quoteCurrencyCode),
    limitPriceMinorUnits: price,
    quantityUnits: quantity,
    createdAt: new Date(created).toISOString(),
    expiresAt: expires === null ? null : new Date(expires).toISOString()
  });
}
function matchLimitOrders(buyOrders, sellOrders, { asOf = Date.now() } = {}) {
  if (!Array.isArray(buyOrders) || !Array.isArray(sellOrders)) {
    throw new TypeError("Buy and sell orders must be arrays.");
  }
  const instant = timestamp(asOf, "Matching time");
  const buys = buyOrders.map((order) => {
    const normalized = createLimitOrder(order);
    if (normalized.side !== "buy") throw new TypeError("Every entry in buyOrders must be a buy order.");
    return normalized;
  });
  const sells = sellOrders.map((order) => {
    const normalized = createLimitOrder(order);
    if (normalized.side !== "sell") throw new TypeError("Every entry in sellOrders must be a sell order.");
    return normalized;
  });
  const all = [...buys, ...sells];
  const ids = /* @__PURE__ */ new Set();
  for (const order of all) {
    if (ids.has(order.id)) throw new TypeError("Order IDs must be unique within a matching batch.");
    ids.add(order.id);
  }
  if (all.some((order) => Date.parse(order.createdAt) > instant)) {
    throw new RangeError("Orders cannot be matched before their creation time.");
  }
  const marketIds = new Set(all.map((order) => order.marketId));
  const currencies = new Set(all.map((order) => order.quoteCurrencyCode));
  if (marketIds.size > 1 || currencies.size > 1) {
    throw new TypeError("Orders from different markets or quote currencies cannot be matched together.");
  }
  const expiredOrderIds = all.filter((order) => order.expiresAt !== null && Date.parse(order.expiresAt) <= instant).map((order) => order.id);
  const activeBuys = buys.filter((order) => order.expiresAt === null || Date.parse(order.expiresAt) > instant).map((order) => ({ ...order }));
  const activeSells = sells.filter((order) => order.expiresAt === null || Date.parse(order.expiresAt) > instant).map((order) => ({ ...order }));
  activeBuys.sort(compareBuy);
  activeSells.sort(compareSell);
  const fills = [];
  const selfTradePreventions = [];
  let buyIndex = 0;
  let sellIndex = 0;
  while (buyIndex < activeBuys.length && sellIndex < activeSells.length) {
    const buy = activeBuys[buyIndex];
    const sell = activeSells[sellIndex];
    if (buy.limitPriceMinorUnits < sell.limitPriceMinorUnits) break;
    if (buy.ownerId === sell.ownerId) {
      const newerOrder = comparePriority(buy, sell) <= 0 ? sell : buy;
      const olderOrder = newerOrder.id === buy.id ? sell : buy;
      selfTradePreventions.push(Object.freeze({
        cancelledOrderId: newerOrder.id,
        olderOrderId: olderOrder.id,
        reason: "self_trade_prevention"
      }));
      if (newerOrder.side === "buy") buyIndex++;
      else sellIndex++;
      continue;
    }
    const quantity = buy.quantityUnits < sell.quantityUnits ? buy.quantityUnits : sell.quantityUnits;
    const restingOrder = comparePriority(buy, sell) <= 0 ? buy : sell;
    const executionPriceMinorUnits = restingOrder.limitPriceMinorUnits;
    fills.push(Object.freeze({
      marketId: buy.marketId,
      quoteCurrencyCode: buy.quoteCurrencyCode,
      buyOrderId: buy.id,
      sellOrderId: sell.id,
      buyerId: buy.ownerId,
      sellerId: sell.ownerId,
      executionPriceMinorUnits,
      quantityUnits: quantity,
      notionalMinorUnits: executionPriceMinorUnits * quantity
    }));
    buy.quantityUnits -= quantity;
    sell.quantityUnits -= quantity;
    if (buy.quantityUnits === 0n) buyIndex++;
    if (sell.quantityUnits === 0n) sellIndex++;
  }
  return Object.freeze({
    marketId: marketIds.size ? [...marketIds][0] : null,
    quoteCurrencyCode: currencies.size ? [...currencies][0] : null,
    fills: Object.freeze(fills),
    remainingBuyOrders: Object.freeze(
      activeBuys.slice(buyIndex).filter((order) => order.quantityUnits > 0n).map((order) => Object.freeze(order))
    ),
    remainingSellOrders: Object.freeze(
      activeSells.slice(sellIndex).filter((order) => order.quantityUnits > 0n).map((order) => Object.freeze(order))
    ),
    expiredOrderIds: Object.freeze(expiredOrderIds),
    selfTradePreventions: Object.freeze(selfTradePreventions)
  });
}
export {
  createLimitOrder,
  matchLimitOrders
};
