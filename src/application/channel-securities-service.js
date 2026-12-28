import { MAX_SIGNED_INT64, normalizeCurrencyCode, toExactInteger } from "../domain/money.js";
const KEY_PATTERN = /^[A-Za-z0-9._:-]{8,160}$/;
const ID_PATTERN = /^[A-Za-z0-9._:-]{1,200}$/;
const MAX_UNITS = 1000000000000n;
async function capture(operation) {
  try {
    return { ok: true, value: await operation() };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error : new Error(String(error)) };
  }
}
function requiredId(value, label) {
  const id = String(value ?? "").trim();
  if (!ID_PATTERN.test(id)) throw new TypeError(label + " is required.");
  return id;
}
function idempotencyKey(value) {
  const result = String(value ?? "").trim();
  if (!KEY_PATTERN.test(result)) throw new TypeError("Idempotency key must contain 8\u2013160 safe characters.");
  return result;
}
function positiveUnits(value, label) {
  let units;
  try {
    units = toExactInteger(value, label);
  } catch {
    throw new TypeError(label + " must be a canonical integer.");
  }
  if (units <= 0n || units > MAX_UNITS) throw new RangeError(label + " is outside the supported range.");
  return units.toString();
}
function positiveMinor(value, label) {
  let amount;
  try {
    amount = toExactInteger(value, label);
  } catch {
    throw new TypeError(label + " must be a canonical integer.");
  }
  if (amount <= 0n) throw new RangeError(label + " must be positive.");
  if (amount > MAX_SIGNED_INT64) throw new RangeError(label + " exceeds the supported signed 64-bit range.");
  return amount.toString();
}
function strictDate(value, label) {
  if (value instanceof Date) {
    if (!Number.isFinite(value.getTime())) throw new TypeError(label + " must be a valid date.");
    return new Date(value.getTime());
  }
  const input = String(value ?? "");
  const match = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}):(\d{2})(?:\.\d{1,3})?(Z|[+-]\d{2}:\d{2}))?$/.exec(input);
  if (!match) throw new TypeError(label + " must be a valid ISO date.");
  const year = Number(match[1]), month = Number(match[2]), day = Number(match[3]);
  const hour = Number(match[4] ?? 0), minute = Number(match[5] ?? 0), second = Number(match[6] ?? 0);
  const calendar = /* @__PURE__ */ new Date(0);
  calendar.setUTCFullYear(year, month - 1, day);
  calendar.setUTCHours(hour, minute, second, 0);
  if (calendar.getUTCFullYear() !== year || calendar.getUTCMonth() !== month - 1 || calendar.getUTCDate() !== day || calendar.getUTCHours() !== hour || calendar.getUTCMinutes() !== minute || calendar.getUTCSeconds() !== second) {
    throw new TypeError(label + " must be a valid ISO date.");
  }
  const parsed = new Date(input);
  if (!Number.isFinite(parsed.getTime())) throw new TypeError(label + " must be a valid ISO date.");
  return parsed;
}
class ChannelSecuritiesService {
  repository;
  getUser;
  constructor({ repository, getUser }) {
    if (!repository) throw new TypeError("Securities repository is required.");
    this.repository = repository;
    this.getUser = getUser ?? (() => null);
  }
  requireUser() {
    const user = this.getUser();
    if (!user?.id) throw new Error("Authentication is required.");
    return String(user.id);
  }
  getMarkets() {
    return capture(async () => {
      this.requireUser();
      return this.repository.getMarkets();
    });
  }
  getMyChannels() {
    return capture(async () => {
      this.requireUser();
      return this.repository.getMyChannels();
    });
  }
  getMarketSnapshot(marketId, { depth = 20 } = {}) {
    return capture(async () => {
      this.requireUser();
      const id = requiredId(marketId, "Market ID");
      if (!Number.isInteger(depth) || depth < 1 || depth > 50) throw new RangeError("Order-book depth must be between 1 and 50.");
      return this.repository.getMarketSnapshot(id, depth);
    });
  }
  getMyPositions({ limit = 50 } = {}) {
    return capture(async () => {
      this.requireUser();
      if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw new RangeError("Position limit must be between 1 and 100.");
      return this.repository.getMyPositions(limit);
    });
  }
  getMyOrders({ limit = 50 } = {}) {
    return capture(async () => {
      this.requireUser();
      if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw new RangeError("Order limit must be between 1 and 100.");
      return this.repository.getMyOrders(limit);
    });
  }
  getMyBondCashflows({ limit = 50 } = {}) {
    return capture(async () => {
      this.requireUser();
      if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw new RangeError("Cashflow limit must be between 1 and 100.");
      return this.repository.getMyBondCashflows(limit);
    });
  }
  listAdminBondObligations({ limit = 100 } = {}) {
    return capture(async () => {
      this.requireUser();
      if (!Number.isInteger(limit) || limit < 1 || limit > 200) throw new RangeError("Obligation limit must be between 1 and 200.");
      return this.repository.listAdminBondObligations(limit);
    });
  }
  processBondObligations({ limit = 50 } = {}) {
    return capture(async () => {
      this.requireUser();
      if (!Number.isInteger(limit) || limit < 1 || limit > 200) throw new RangeError("Processing limit must be between 1 and 200.");
      return this.repository.processBondObligations(limit);
    });
  }
  issueInstrument(input = {}) {
    return capture(async () => {
      this.requireUser();
      const channelId = requiredId(input.channelId, "Channel ID");
      const type = String(input.instrumentType ?? "");
      if (type !== "equity" && type !== "bond") throw new TypeError("Instrument type must be equity or bond.");
      const symbol = String(input.symbol ?? "").trim().toUpperCase();
      if (!/^[A-Z][A-Z0-9._-]{1,14}$/.test(symbol)) throw new TypeError("Ticker must contain 2\u201315 uppercase letters, digits or ._- characters.");
      const name = String(input.name ?? "").trim();
      if (name.length < 2 || name.length > 100) throw new RangeError("Instrument name must contain 2\u2013100 characters.");
      const description = String(input.description ?? "");
      if (description.length > 4e3) throw new RangeError("Instrument description cannot exceed 4000 characters.");
      const currencyCode = normalizeCurrencyCode(input.currencyCode);
      const totalUnits = positiveUnits(input.totalUnits, "Total units");
      const initialPriceMinorUnits = positiveMinor(input.initialPriceMinorUnits, "Initial price");
      const parValueMinorUnits = input.parValueMinorUnits == null ? null : positiveMinor(input.parValueMinorUnits, "Par value");
      let couponRateBps = null;
      let couponPeriodDays = null;
      let maturityAt = null;
      if (type === "bond") {
        couponRateBps = input.couponRateBps ?? NaN;
        couponPeriodDays = input.couponPeriodDays ?? NaN;
        if (!Number.isInteger(couponRateBps) || couponRateBps < 1 || couponRateBps > 5e4) {
          throw new RangeError("Bond coupon rate must be 1\u201350000 basis points.");
        }
        if (![30, 90, 180, 365].includes(couponPeriodDays)) throw new RangeError("Unsupported bond coupon period.");
        if (!parValueMinorUnits) throw new TypeError("Bond face value is required.");
        const date = strictDate(input.maturityAt ?? "", "Bond maturity");
        if (date.getTime() <= Date.now()) throw new RangeError("Bond maturity must be in the future.");
        maturityAt = date.toISOString();
      } else if (input.couponRateBps != null || input.couponPeriodDays != null || input.maturityAt != null) {
        throw new TypeError("Equity instruments cannot contain bond coupon terms.");
      }
      return this.repository.issueInstrument({
        channelId,
        instrumentType: type,
        symbol,
        name,
        description,
        currencyCode,
        totalUnits,
        initialPriceMinorUnits,
        parValueMinorUnits,
        couponRateBps,
        couponPeriodDays,
        maturityAt,
        idempotencyKey: idempotencyKey(input.idempotencyKey)
      });
    });
  }
  placeLimitOrder(input = {}) {
    return capture(async () => {
      this.requireUser();
      const marketId = requiredId(input.marketId, "Market ID");
      if (input.side !== "buy" && input.side !== "sell") throw new TypeError("Order side must be buy or sell.");
      const limitPriceMinorUnits = positiveMinor(input.limitPriceMinorUnits, "Limit price");
      const quantityUnits = positiveUnits(input.quantityUnits, "Order quantity");
      const expiresAt = input.expiresAt == null ? null : strictDate(input.expiresAt, "Order expiry");
      const now = Date.now();
      if (expiresAt && (!Number.isFinite(expiresAt.getTime()) || expiresAt.getTime() <= now || expiresAt.getTime() > now + 30 * 864e5)) {
        throw new RangeError("Order expiry must be within the next 30 days.");
      }
      return this.repository.placeLimitOrder({
        marketId,
        side: input.side,
        limitPriceMinorUnits,
        quantityUnits,
        idempotencyKey: idempotencyKey(input.idempotencyKey),
        expiresAt: expiresAt?.toISOString() ?? null
      });
    });
  }
  subscribeToQuotes(marketId, onTick) {
    this.requireUser();
    return this.repository.subscribeToQuotes(requiredId(marketId, "Market ID"), onTick);
  }
  cancelOrder(orderId) {
    return capture(async () => {
      this.requireUser();
      return this.repository.cancelOrder(requiredId(orderId, "Order ID"));
    });
  }
}
export {
  ChannelSecuritiesService
};
