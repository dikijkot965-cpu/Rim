/**
 * Exact arithmetic for RIM internal virtual currencies.
 * Monetary values use integer minor units; floating-point amounts are rejected.
 */
const CURRENCY_CODE_PATTERN = /^[A-Z][A-Z0-9_-]{1,11}$/;
const MAX_FRACTION_DIGITS = 6;
export const MAX_SIGNED_INT64 = 9223372036854775807n;

export interface Money {
  readonly currencyCode: string;
  readonly minorUnits: bigint;
}

export function normalizeCurrencyCode(value: unknown): string {
  const code = String(value ?? '').trim().toUpperCase();
  if (!CURRENCY_CODE_PATTERN.test(code)) throw new TypeError('Invalid currency code.');
  return code;
}

function integer(value: unknown, label: string): bigint {
  if (typeof value === 'bigint') return value;
  if (typeof value === 'number' && Number.isSafeInteger(value)) return BigInt(value);
  if (typeof value === 'string' && /^-?(0|[1-9]\\d*)$/.test(value)) return BigInt(value);
  throw new TypeError(`${label} must be a BigInt, safe integer, or canonical integer string.`);
}

function scaleOf(value: number): number {
  if (!Number.isInteger(value) || value < 0 || value > MAX_FRACTION_DIGITS) {
    throw new RangeError(`Fraction digits must be between 0 and ${MAX_FRACTION_DIGITS}.`);
  }
  return value;
}

export function toExactInteger(value: bigint | number | string, label = 'Integer amount'): bigint {
  return integer(value, label);
}

export const toMinorUnits = (value: bigint | number | string): bigint => toExactInteger(value, 'Minor-unit amount');

export function parseDecimalAmount(value: unknown, fractionDigits: number): bigint {
  const scale = scaleOf(fractionDigits);
  const match = /^(-?)(0|[1-9]\\d*)(?:\\.(\\d+))?$/.exec(String(value ?? '').trim());
  if (!match) throw new TypeError('Amount must be a plain decimal string.');
  const fraction = match[3] || '';
  if (fraction.length > scale) throw new RangeError('Amount has excessive fractional precision.');
  const absolute = BigInt(match[2]) * (10n ** BigInt(scale))
    + (fraction ? BigInt(fraction.padEnd(scale, '0')) : 0n);
  return match[1] === '-' ? -absolute : absolute;
}

export function formatDecimalAmount(
  value: bigint | number | string,
  fractionDigits: number,
  { trimTrailingZeros = true }: { trimTrailingZeros?: boolean } = {}
): string {
  const scale = scaleOf(fractionDigits);
  const amount = integer(value, 'Minor-unit amount');
  const negative = amount < 0n;
  const absolute = negative ? -amount : amount;
  const factor = 10n ** BigInt(scale);
  const whole = absolute / factor;
  if (!scale) return `${negative ? '-' : ''}${whole}`;
  let fraction = String(absolute % factor).padStart(scale, '0');
  if (trimTrailingZeros) fraction = fraction.replace(/0+$/, '');
  return `${negative ? '-' : ''}${whole}${fraction ? `.${fraction}` : ''}`;
}

export function createMoney(currencyCode: string, minorUnits: bigint | number | string): Money {
  return Object.freeze({ currencyCode: normalizeCurrencyCode(currencyCode), minorUnits: integer(minorUnits, 'Minor-unit amount') });
}

function sameCurrency(a: Money, b: Money): void {
  if (!a || !b || a.currencyCode !== b.currencyCode) throw new TypeError('Money operations require the same currency.');
}

export function addMoney(a: Money, b: Money): Money {
  sameCurrency(a, b);
  return createMoney(a.currencyCode, a.minorUnits + b.minorUnits);
}

export function subtractMoney(a: Money, b: Money): Money {
  sameCurrency(a, b);
  return createMoney(a.currencyCode, a.minorUnits - b.minorUnits);
}

export function compareMoney(a: Money, b: Money): -1 | 0 | 1 {
  sameCurrency(a, b);
  return a.minorUnits < b.minorUnits ? -1 : a.minorUnits > b.minorUnits ? 1 : 0;
}

function halfEven(numerator: bigint, denominator: bigint): bigint {
  if (denominator <= 0n) throw new RangeError('Ratio denominator must be positive.');
  const negative = numerator < 0n;
  const absolute = negative ? -numerator : numerator;
  let quotient = absolute / denominator;
  const remainder = absolute % denominator;
  if (remainder * 2n > denominator || (remainder * 2n === denominator && quotient % 2n === 1n)) quotient++;
  return negative ? -quotient : quotient;
}

/** Multiply by an exact rational factor using deterministic half-even rounding. */
export function multiplyMoneyByRatio(
  money: Money,
  numerator: bigint | number | string,
  denominator: bigint | number | string
): Money {
  const n = integer(numerator, 'Ratio numerator');
  const d = integer(denominator, 'Ratio denominator');
  if (d <= 0n) throw new RangeError('Ratio denominator must be positive.');
  return createMoney(money.currencyCode, halfEven(money.minorUnits * n, d));
}
