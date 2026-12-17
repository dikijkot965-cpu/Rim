import { normalizeCurrencyCode, toMinorUnits } from './money.js';

const ID = /^[A-Za-z0-9._:-]{1,128}$/;
const SECURITY_CODE = /^[A-Z][A-Z0-9_-]{2,15}$/;
const positive = value => {
  const amount = toMinorUnits(value);
  if (amount <= 0n) throw new RangeError('Amount must be positive.');
  return amount;
};
const required = (value, label) => {
  const text = String(value ?? '').trim();
  if (!ID.test(text)) throw new TypeError(label + ' is invalid.');
  return text;
};
const roundHalfEven = (n, d) => {
  if (d <= 0n) throw new RangeError('Denominator must be positive.');
  const sign = n < 0n ? -1n : 1n;
  const a = n < 0n ? -n : n;
  let q = a / d;
  const r = a % d;
  if (r * 2n > d || (r * 2n === d && q % 2n === 1n)) q += 1n;
  return q * sign;
};
const timestamp = (value, label) => {
  const ms = value instanceof Date ? value.getTime() : Date.parse(String(value ?? ''));
  if (!Number.isFinite(ms)) throw new TypeError(label + ' must be a valid ISO date.');
  return new Date(ms).toISOString();
};

/** Immutable definition of a channel-issued, closed-loop virtual security. */
export function createChannelSecurity(input = {}) {
  const type = input.type;
  if (!['equity', 'bond'].includes(type)) throw new TypeError('Security type must be equity or bond.');
  const channelId = required(input.channelId, 'Channel ID');
  const issuerUserId = required(input.issuerUserId, 'Issuer user ID');
  const code = String(input.code ?? '').trim().toUpperCase();
  if (!SECURITY_CODE.test(code)) throw new TypeError('Security code must contain 3–16 uppercase letters, digits, _ or -.');
  const name = String(input.name ?? '').trim();
  if (name.length < 3 || name.length > 100) throw new RangeError('Security name must contain 3–100 characters.');
  const totalUnits = positive(input.totalUnits);
  const quoteCurrencyCode = normalizeCurrencyCode(input.quoteCurrencyCode);
  const createdAt = timestamp(input.createdAt ?? new Date(), 'Creation time');

  if (type === 'equity') {
    return Object.freeze({
      type, channelId, issuerUserId, code, name, totalUnits, quoteCurrencyCode,
      initialPriceMinorUnits: positive(input.initialPriceMinorUnits),
      createdAt, status: input.status ?? 'draft'
    });
  }

  const faceValueMinorUnits = positive(input.faceValueMinorUnits);
  const couponRateBasisPoints = Number(input.couponRateBasisPoints);
  const paymentsPerYear = Number(input.paymentsPerYear);
  if (!Number.isInteger(couponRateBasisPoints) || couponRateBasisPoints < 0 || couponRateBasisPoints > 100000) {
    throw new RangeError('Coupon rate must be an integer from 0 to 100000 basis points.');
  }
  if (![1, 2, 4, 12].includes(paymentsPerYear)) {
    throw new RangeError('Coupon frequency must be 1, 2, 4 or 12 payments per year.');
  }
  const issuedAt = timestamp(input.issuedAt ?? createdAt, 'Issue date');
  const maturesAt = timestamp(input.maturesAt, 'Maturity date');
  if (Date.parse(maturesAt) <= Date.parse(issuedAt)) throw new RangeError('Maturity must be after issue date.');
  return Object.freeze({
    type, channelId, issuerUserId, code, name, totalUnits, quoteCurrencyCode,
    faceValueMinorUnits, couponRateBasisPoints, paymentsPerYear,
    issuedAt, maturesAt, createdAt, status: input.status ?? 'draft'
  });
}

/** Exact coupon amount for a whole bond position, rounded half-to-even once. */
export function calculateBondCoupon({ faceValueMinorUnits, units, couponRateBasisPoints, paymentsPerYear }) {
  const face = positive(faceValueMinorUnits);
  const quantity = positive(units);
  const rate = Number(couponRateBasisPoints);
  const frequency = Number(paymentsPerYear);
  if (!Number.isInteger(rate) || rate < 0 || rate > 100000) throw new RangeError('Invalid coupon rate.');
  if (![1, 2, 4, 12].includes(frequency)) throw new RangeError('Invalid coupon frequency.');
  return Object.freeze({
    amountMinorUnits: roundHalfEven(face * quantity * BigInt(rate), 10000n * BigInt(frequency))
  });
}

export function calculateEquityMarketValue({ priceMinorUnits, outstandingUnits }) {
  return positive(priceMinorUnits) * positive(outstandingUnits);
}

export function calculateOwnershipBasisPoints({ ownedUnits, totalUnits }) {
  const owned = toMinorUnits(ownedUnits);
  const total = positive(totalUnits);
  if (owned < 0n || owned > total) throw new RangeError('Owned units must be between zero and total issued units.');
  return roundHalfEven(owned * 10000n, total);
}

export function assertChannelSecurityTradable(security, { channelActive, issuerVerified, marketActive } = {}) {
  if (!security || !['equity', 'bond'].includes(security.type)) throw new TypeError('Unknown channel security.');
  if (security.status !== 'active') throw new Error('Security is not active.');
  if (channelActive !== true) throw new Error('The issuing channel is unavailable.');
  if (issuerVerified !== true) throw new Error('The channel issuer has not been verified.');
  if (marketActive !== true) throw new Error('The security market is not active.');
  if (security.type === 'bond' && Date.now() >= Date.parse(security.maturesAt)) {
    throw new Error('Matured bonds cannot accept new buy orders.');
  }
  return true;
}
