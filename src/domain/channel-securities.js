import { MAX_SIGNED_INT64, normalizeCurrencyCode, toExactInteger } from "./money.js";
const ID = /^[A-Za-z0-9._:-]{1,200}$/;
const SECURITY_CODE = /^[A-Z][A-Z0-9._-]{1,14}$/;
const MAX_SECURITY_UNITS = 1000000000000n;
const SECURITY_STATUSES = /* @__PURE__ */ new Set(["draft", "active", "paused", "matured", "retired"]);
function integer(value, label) {
  try {
    return toExactInteger(value, label);
  } catch {
    throw new TypeError(label + " must be a canonical integer.");
  }
}
function positiveUnits(value, label = "Units") {
  const amount = integer(value, label);
  if (amount <= 0n) throw new RangeError(label + " must be positive.");
  if (amount > MAX_SECURITY_UNITS) throw new RangeError(label + " exceeds the supported issuance limit.");
  return amount;
}
function positiveMinorUnits(value, label = "Amount") {
  const amount = integer(value, label);
  if (amount <= 0n) throw new RangeError(label + " must be positive.");
  if (amount > MAX_SIGNED_INT64) throw new RangeError(label + " exceeds the supported signed 64-bit range.");
  return amount;
}
function nonNegativeUnits(value, label = "Units") {
  const amount = integer(value, label);
  if (amount < 0n) throw new RangeError(label + " cannot be negative.");
  return amount;
}
function required(value, label) {
  const result = String(value ?? "").trim();
  if (!ID.test(result)) throw new TypeError(label + " is invalid.");
  return result;
}
function roundHalfEven(numerator, denominator) {
  if (denominator <= 0n) throw new RangeError("Denominator must be positive.");
  const negative = numerator < 0n;
  const absolute = negative ? -numerator : numerator;
  let quotient = absolute / denominator;
  const remainder = absolute % denominator;
  if (remainder * 2n > denominator || remainder * 2n === denominator && quotient % 2n === 1n) quotient++;
  return negative ? -quotient : quotient;
}
function timestamp(value, label) {
  if (value instanceof Date) {
    if (!Number.isFinite(value.getTime())) throw new TypeError(label + " must be a valid ISO date.");
    return value.toISOString();
  }
  if (typeof value === "number") {
    const date = new Date(value);
    if (!Number.isFinite(date.getTime())) throw new TypeError(label + " must be a valid ISO date.");
    return date.toISOString();
  }
  const input = String(value ?? "");
  const match = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}):(\d{2})(?:\.\d{1,3})?(Z|[+-]\d{2}:\d{2}))?$/.exec(input);
  if (!match) throw new TypeError(label + " must be a valid ISO date.");
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4] ?? 0);
  const minute = Number(match[5] ?? 0);
  const second = Number(match[6] ?? 0);
  const calendar = /* @__PURE__ */ new Date(0);
  calendar.setUTCFullYear(year, month - 1, day);
  calendar.setUTCHours(hour, minute, second, 0);
  if (calendar.getUTCFullYear() !== year || calendar.getUTCMonth() !== month - 1 || calendar.getUTCDate() !== day || calendar.getUTCHours() !== hour || calendar.getUTCMinutes() !== minute || calendar.getUTCSeconds() !== second) {
    throw new TypeError(label + " must be a valid ISO date.");
  }
  const parsed = new Date(input);
  if (!Number.isFinite(parsed.getTime())) throw new TypeError(label + " must be a valid ISO date.");
  return parsed.toISOString();
}
function createChannelSecurity(input = {}) {
  const type = input.type;
  if (type !== "equity" && type !== "bond") throw new TypeError("Security type must be equity or bond.");
  const channelId = required(input.channelId, "Channel ID");
  const issuerUserId = required(input.issuerUserId, "Issuer user ID");
  const code = String(input.code ?? "").trim().toUpperCase();
  if (!SECURITY_CODE.test(code)) throw new TypeError("Security code must contain 2\u201315 uppercase letters, digits or ._- characters.");
  const name = String(input.name ?? "").trim();
  if (name.length < 2 || name.length > 100) throw new RangeError("Security name must contain 2\u2013100 characters.");
  const totalUnits = positiveUnits(input.totalUnits, "Total units");
  const quoteCurrencyCode = normalizeCurrencyCode(input.quoteCurrencyCode);
  const initialPriceMinorUnits = positiveMinorUnits(input.initialPriceMinorUnits, "Initial price");
  const createdAt = timestamp(input.createdAt ?? /* @__PURE__ */ new Date(), "Creation time");
  const status = input.status ?? "draft";
  if (!SECURITY_STATUSES.has(status)) throw new TypeError("Unsupported channel security status.");
  if (type === "equity") {
    if (input.parValueMinorUnits != null || input.couponRateBps != null || input.couponPeriodDays != null || input.maturityAt != null) {
      throw new TypeError("Equity instruments cannot contain bond terms.");
    }
    return Object.freeze({
      type,
      channelId,
      issuerUserId,
      code,
      name,
      totalUnits,
      quoteCurrencyCode,
      initialPriceMinorUnits,
      createdAt,
      status
    });
  }
  const parValueMinorUnits = positiveMinorUnits(input.parValueMinorUnits, "Bond par value");
  const couponRateBps = Number(input.couponRateBps);
  const couponPeriodDays = Number(input.couponPeriodDays);
  if (!Number.isInteger(couponRateBps) || couponRateBps < 1 || couponRateBps > 5e4) {
    throw new RangeError("Bond coupon rate must be an integer from 1 to 50000 basis points.");
  }
  if (![30, 90, 180, 365].includes(couponPeriodDays)) throw new RangeError("Unsupported bond coupon period.");
  const issuedAt = timestamp(input.issuedAt ?? createdAt, "Issue date");
  const maturityAt = timestamp(input.maturityAt, "Maturity date");
  if (Date.parse(maturityAt) <= Date.parse(issuedAt)) throw new RangeError("Maturity must be after issue date.");
  return Object.freeze({
    type,
    channelId,
    issuerUserId,
    code,
    name,
    totalUnits,
    quoteCurrencyCode,
    initialPriceMinorUnits,
    parValueMinorUnits,
    couponRateBps,
    couponPeriodDays,
    issuedAt,
    maturityAt,
    createdAt,
    status
  });
}
function calculateBondCoupon({
  parValueMinorUnits,
  units,
  couponRateBps,
  couponPeriodDays
}) {
  const face = positiveMinorUnits(parValueMinorUnits, "Bond par value");
  const quantity = positiveUnits(units, "Bond units");
  const rate = Number(couponRateBps);
  const period = Number(couponPeriodDays);
  if (!Number.isInteger(rate) || rate < 1 || rate > 5e4) throw new RangeError("Invalid coupon rate.");
  if (![30, 90, 180, 365].includes(period)) throw new RangeError("Invalid coupon period.");
  const amountMinorUnits = roundHalfEven(face * quantity * BigInt(rate) * BigInt(period), 10000n * 365n);
  if (amountMinorUnits > MAX_SIGNED_INT64) throw new RangeError("Bond coupon exceeds the supported signed 64-bit range.");
  return Object.freeze({ amountMinorUnits });
}
function calculateEquityMarketValue({ priceMinorUnits, outstandingUnits }) {
  return positiveMinorUnits(priceMinorUnits, "Share price") * positiveUnits(outstandingUnits, "Outstanding units");
}
function calculateOwnershipBasisPoints({ ownedUnits, totalUnits }) {
  const owned = nonNegativeUnits(ownedUnits, "Owned units");
  const total = positiveUnits(totalUnits, "Total units");
  if (owned > total) throw new RangeError("Owned units must be between zero and total issued units.");
  return roundHalfEven(owned * 10000n, total);
}
function assertChannelSecurityTradable(security, { channelActive, issuerVerified, marketActive } = {}) {
  if (!security || security.type !== "equity" && security.type !== "bond") throw new TypeError("Unknown channel security.");
  if (security.status !== "active") throw new Error("Security is not active.");
  if (channelActive !== true) throw new Error("The issuing channel is unavailable.");
  if (issuerVerified !== true) throw new Error("The channel issuer has not been verified.");
  if (marketActive !== true) throw new Error("The security market is not active.");
  if (security.type === "bond" && Date.now() >= Date.parse(security.maturityAt)) {
    throw new Error("Matured bonds cannot accept new buy orders.");
  }
  return true;
}
export {
  assertChannelSecurityTradable,
  calculateBondCoupon,
  calculateEquityMarketValue,
  calculateOwnershipBasisPoints,
  createChannelSecurity
};
