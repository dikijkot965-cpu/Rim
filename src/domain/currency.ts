/**
 * Currency-definition, issuance and exact internal FX-quote rules.
 * Rates are expressed as target minor units per source minor unit.
 */
import {
  createMoney,
  multiplyMoneyByRatio,
  normalizeCurrencyCode,
  toMinorUnits
} from './money.js';
import type { Money } from './money.js';

type MinorUnitInput = bigint | number | string;
type TimestampInput = Date | number | string;

export type CurrencyIssuerType = 'platform' | 'central_bank' | 'private_user' | 'organization';
export type CurrencyStatus = 'draft' | 'active' | 'frozen' | 'retired';

export interface CurrencyDefinitionInput {
  currencyCode: string;
  name: string;
  symbol: string;
  description?: string;
  issuerType: CurrencyIssuerType;
  issuerId: string;
  fractionDigits?: number;
  status?: CurrencyStatus;
  initialSupplyMinorUnits?: MinorUnitInput;
  maxSupplyMinorUnits?: MinorUnitInput | null;
  allowTransfers?: boolean;
  allowTrading?: boolean;
}

export interface CurrencyDefinition {
  readonly currencyCode: string;
  readonly name: string;
  readonly symbol: string;
  readonly description: string;
  readonly issuerType: CurrencyIssuerType;
  readonly issuerId: string;
  readonly fractionDigits: number;
  readonly status: CurrencyStatus;
  readonly initialSupplyMinorUnits: bigint;
  readonly maxSupplyMinorUnits: bigint | null;
  readonly allowTransfers: boolean;
  readonly allowTrading: boolean;
}

export interface ExchangeQuoteInput {
  id: string;
  baseCurrencyCode: string;
  quoteCurrencyCode: string;
  rateNumerator: MinorUnitInput;
  rateDenominator: MinorUnitInput;
  feeBasisPoints?: number;
  issuedAt?: TimestampInput;
  expiresAt: TimestampInput;
}

export interface ExchangeQuote {
  readonly id: string;
  readonly baseCurrencyCode: string;
  readonly quoteCurrencyCode: string;
  readonly rateNumerator: bigint;
  readonly rateDenominator: bigint;
  readonly feeBasisPoints: number;
  readonly issuedAt: string;
  readonly expiresAt: string;
}

export interface ExchangeCalculation {
  readonly quoteId: string;
  readonly sourceAmount: Money;
  readonly grossAmount: Money;
  readonly feeAmount: Money;
  readonly netAmount: Money;
}

const ISSUER_TYPES: ReadonlySet<CurrencyIssuerType> = new Set([
  'platform',
  'central_bank',
  'private_user',
  'organization'
]);
const CURRENCY_STATUSES: ReadonlySet<CurrencyStatus> = new Set([
  'draft',
  'active',
  'frozen',
  'retired'
]);

function requiredText(value: unknown, label: string, maxLength = 128): string {
  const text = String(value ?? '').trim();
  if (!text || text.length > maxLength) {
    throw new TypeError(`${label} must contain 1–${maxLength} characters.`);
  }
  return text;
}

function timestamp(value: unknown, label: string): number {
  const result = value instanceof Date
    ? value.getTime()
    : typeof value === 'number'
      ? value
      : Date.parse(String(value ?? ''));
  if (!Number.isFinite(result)) throw new TypeError(`${label} must be a valid timestamp.`);
  return result;
}

function validateFractionDigits(value: number): number {
  if (!Number.isInteger(value) || value < 0 || value > 6) {
    throw new RangeError('Currency fraction digits must be an integer from 0 to 6.');
  }
  return value;
}

export function createCurrencyDefinition({
  currencyCode,
  name,
  symbol,
  description = '',
  issuerType,
  issuerId,
  fractionDigits = 2,
  status = 'draft',
  initialSupplyMinorUnits = 0n,
  maxSupplyMinorUnits = null,
  allowTransfers = true,
  allowTrading = false
}: CurrencyDefinitionInput): CurrencyDefinition {
  const code = normalizeCurrencyCode(currencyCode);
  const type = requiredText(issuerType, 'Issuer type') as CurrencyIssuerType;
  const currencyStatus = requiredText(status, 'Currency status') as CurrencyStatus;
  if (!ISSUER_TYPES.has(type)) throw new TypeError('Unsupported currency issuer type.');
  if (!CURRENCY_STATUSES.has(currencyStatus)) throw new TypeError('Unsupported currency status.');
  if (typeof allowTransfers !== 'boolean' || typeof allowTrading !== 'boolean') {
    throw new TypeError('Currency transfer and trading flags must be booleans.');
  }

  const initialSupply = toMinorUnits(initialSupplyMinorUnits);
  const maximumSupply = maxSupplyMinorUnits == null ? null : toMinorUnits(maxSupplyMinorUnits);
  if (initialSupply < 0n) throw new RangeError('Initial currency supply cannot be negative.');
  if (maximumSupply !== null && maximumSupply <= 0n) throw new RangeError('Maximum currency supply must be positive.');
  if (maximumSupply !== null && initialSupply > maximumSupply) {
    throw new RangeError('Initial currency supply exceeds its maximum supply.');
  }

  return Object.freeze({
    currencyCode: code,
    name: requiredText(name, 'Currency name', 80),
    symbol: requiredText(symbol, 'Currency symbol', 12),
    description: String(description ?? '').trim().slice(0, 500),
    issuerType: type,
    issuerId: requiredText(issuerId, 'Issuer ID'),
    fractionDigits: validateFractionDigits(fractionDigits),
    status: currencyStatus,
    initialSupplyMinorUnits: initialSupply,
    maxSupplyMinorUnits: maximumSupply,
    allowTransfers,
    allowTrading
  });
}

/** Return the new supply only when the authenticated issuer may mint this amount. */
export function assertCanIssue(
  currency: CurrencyDefinitionInput | CurrencyDefinition,
  actorId: unknown,
  currentSupplyMinorUnits: MinorUnitInput,
  amountMinorUnits: MinorUnitInput
): bigint {
  const definition = createCurrencyDefinition(currency);
  if (definition.status !== 'active') throw new Error('Currency is not active for issuance.');
  if (requiredText(actorId, 'Actor ID') !== definition.issuerId) {
    throw new Error('Only the registered currency issuer may issue this currency.');
  }
  const current = toMinorUnits(currentSupplyMinorUnits);
  const amount = toMinorUnits(amountMinorUnits);
  if (current < 0n) throw new RangeError('Current currency supply cannot be negative.');
  if (amount <= 0n) throw new RangeError('Issuance amount must be positive.');
  const nextSupply = current + amount;
  if (definition.maxSupplyMinorUnits !== null && nextSupply > definition.maxSupplyMinorUnits) {
    throw new RangeError('Issuance would exceed the currency supply cap.');
  }
  return nextSupply;
}

export function assertCanTransfer(
  currency: CurrencyDefinitionInput | CurrencyDefinition,
  amountMinorUnits: MinorUnitInput
): true {
  const definition = createCurrencyDefinition(currency);
  if (definition.status !== 'active' || !definition.allowTransfers) {
    throw new Error('Currency transfers are disabled.');
  }
  if (toMinorUnits(amountMinorUnits) <= 0n) throw new RangeError('Transfer amount must be positive.');
  return true;
}

export function assertCanTrade(
  currency: CurrencyDefinitionInput | CurrencyDefinition,
  amountMinorUnits: MinorUnitInput
): true {
  const definition = createCurrencyDefinition(currency);
  if (definition.status !== 'active' || !definition.allowTrading) {
    throw new Error('Currency trading is disabled.');
  }
  if (toMinorUnits(amountMinorUnits) <= 0n) throw new RangeError('Trade amount must be positive.');
  return true;
}

export function createExchangeQuote({
  id,
  baseCurrencyCode,
  quoteCurrencyCode,
  rateNumerator,
  rateDenominator,
  feeBasisPoints = 0,
  issuedAt = new Date().toISOString(),
  expiresAt
}: ExchangeQuoteInput): ExchangeQuote {
  const base = normalizeCurrencyCode(baseCurrencyCode);
  const quote = normalizeCurrencyCode(quoteCurrencyCode);
  if (base === quote) throw new TypeError('Exchange quote currencies must be different.');
  const numerator = toMinorUnits(rateNumerator);
  const denominator = toMinorUnits(rateDenominator);
  if (numerator <= 0n || denominator <= 0n) throw new RangeError('Exchange rate must be a positive rational number.');
  if (!Number.isInteger(feeBasisPoints) || feeBasisPoints < 0 || feeBasisPoints > 9999) {
    throw new RangeError('Exchange fee must be between 0 and 9999 basis points.');
  }
  const issued = timestamp(issuedAt, 'Quote issue time');
  const expires = timestamp(expiresAt, 'Quote expiry');
  if (expires <= issued) throw new RangeError('Quote expiry must be after issue time.');

  return Object.freeze({
    id: requiredText(id, 'Quote ID'),
    baseCurrencyCode: base,
    quoteCurrencyCode: quote,
    rateNumerator: numerator,
    rateDenominator: denominator,
    feeBasisPoints,
    issuedAt: new Date(issued).toISOString(),
    expiresAt: new Date(expires).toISOString()
  });
}

/** Calculate a fixed quote with deterministic half-even rounding and a target-currency fee. */
export function calculateExchange(
  quote: ExchangeQuoteInput | ExchangeQuote,
  sourceAmountMinorUnits: MinorUnitInput,
  now: TimestampInput = Date.now()
): ExchangeCalculation {
  const normalized = createExchangeQuote(quote);
  const instant = timestamp(now, 'Exchange time');
  if (instant < Date.parse(normalized.issuedAt)) throw new Error('Exchange quote is not active yet.');
  if (instant >= Date.parse(normalized.expiresAt)) throw new Error('Exchange quote has expired.');

  const sourceAmount = toMinorUnits(sourceAmountMinorUnits);
  if (sourceAmount <= 0n) throw new RangeError('Exchange source amount must be positive.');

  const grossMinorUnits = multiplyMoneyByRatio(
    createMoney(normalized.baseCurrencyCode, sourceAmount),
    normalized.rateNumerator,
    normalized.rateDenominator
  ).minorUnits;
  if (grossMinorUnits <= 0n) throw new RangeError('Exchange output rounds to zero.');

  const grossAmount = createMoney(normalized.quoteCurrencyCode, grossMinorUnits);
  const feeMinorUnits = multiplyMoneyByRatio(grossAmount, BigInt(normalized.feeBasisPoints), 10000n).minorUnits;
  const netMinorUnits = grossMinorUnits - feeMinorUnits;
  if (netMinorUnits <= 0n) throw new RangeError('Exchange fee consumes the entire output.');

  return Object.freeze({
    quoteId: normalized.id,
    sourceAmount: createMoney(normalized.baseCurrencyCode, sourceAmount),
    grossAmount,
    feeAmount: createMoney(normalized.quoteCurrencyCode, feeMinorUnits),
    netAmount: createMoney(normalized.quoteCurrencyCode, netMinorUnits)
  });
}
