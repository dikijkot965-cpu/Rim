import { calculateReserveRequirement } from './banking-operations.js';
import type { ReserveRequirement } from './banking-operations.js';
import { normalizeCurrencyCode, toMinorUnits } from './money.js';

type MinorUnitInput = bigint | number | string;
type PolicyProductType = 'deposit' | 'loan';
type OpenMarketOperationType = 'purchase' | 'sale';

const BPS = 10_000n;
const MAX_RATE_BPS = 100_000;
const DAY_BASES: ReadonlySet<number> = new Set([360, 365, 366]);

export interface CreateMonetaryPolicyDecisionInput {
  readonly id: string;
  readonly version: number;
  readonly currencyCode: string;
  readonly previousPolicyRateBasisPoints: number;
  readonly policyRateBasisPoints: number;
  readonly reserveRatioBasisPoints: number;
  readonly depositFacilitySpreadBasisPoints?: number;
  readonly lendingFacilitySpreadBasisPoints?: number;
  readonly effectiveAt: string;
  readonly reason: string;
  readonly decidedBy: string;
}

export interface MonetaryPolicyDecision {
  readonly id: string;
  readonly version: number;
  readonly currencyCode: string;
  readonly previousPolicyRateBasisPoints: number;
  readonly policyRateBasisPoints: number;
  readonly changeBasisPoints: number;
  readonly reserveRatioBasisPoints: number;
  readonly depositFacilityRateBasisPoints: number;
  readonly lendingFacilityRateBasisPoints: number;
  readonly effectiveAt: string;
  readonly reason: string;
  readonly decidedBy: string;
}

export interface CalculatePolicyRatePassThroughInput {
  readonly previousProductRateBasisPoints: number;
  readonly previousPolicyRateBasisPoints: number;
  readonly nextPolicyRateBasisPoints: number;
  readonly passThroughBasisPoints: number;
  readonly minimumProductRateBasisPoints?: number;
  readonly maximumProductRateBasisPoints?: number;
}

export interface PolicyRatePassThroughResult {
  readonly previousProductRateBasisPoints: number;
  readonly policyRateChangeBasisPoints: number;
  readonly passThroughBasisPoints: number;
  readonly appliedChangeBasisPoints: number;
  readonly unconstrainedRateBasisPoints: number;
  readonly nextProductRateBasisPoints: number;
  readonly constrained: boolean;
}

export interface BankRateProductInput {
  readonly productId: string;
  readonly productType: PolicyProductType;
  readonly currencyCode: string;
  readonly annualRateBasisPoints: number;
  readonly passThroughBasisPoints: number;
  readonly minimumProductRateBasisPoints?: number;
  readonly maximumProductRateBasisPoints?: number;
}

export interface BankRateProductUpdate {
  readonly productId: string;
  readonly productType: PolicyProductType;
  readonly currencyCode: string;
  readonly previousRateBasisPoints: number;
  readonly nextRateBasisPoints: number;
  readonly appliedChangeBasisPoints: number;
  readonly constrained: boolean;
}

export interface CalculateOpenMarketOperationInput {
  readonly operation: OpenMarketOperationType;
  readonly amountMinorUnits: MinorUnitInput;
}

export interface OpenMarketOperationResult {
  readonly operation: OpenMarketOperationType;
  readonly amountMinorUnits: string;
  readonly bankingSystemLiquidityDeltaMinorUnits: string;
  readonly direction: 'inject' | 'absorb';
}

export interface CalculateStandingFacilityQuoteInput {
  readonly principalMinorUnits: MinorUnitInput;
  readonly annualRateBasisPoints: number;
  readonly termDays: number;
  readonly dayCountBasis?: number;
  readonly feeBasisPoints?: number;
}

export interface StandingFacilityQuote {
  readonly principalMinorUnits: string;
  readonly interestMinorUnits: string;
  readonly feeMinorUnits: string;
  readonly totalRepaymentMinorUnits: string;
  readonly termDays: number;
  readonly dayCountBasis: number;
}

export interface BankReservePositionInput {
  readonly bankId: string;
  readonly currencyCode: string;
  readonly depositLiabilitiesMinorUnits: MinorUnitInput;
  readonly reserveBalanceMinorUnits: MinorUnitInput;
}

export interface AssessBankReserveComplianceInput {
  readonly decision: MonetaryPolicyDecision;
  readonly bankPositions: readonly BankReservePositionInput[];
}

export interface BankReserveComplianceRow {
  readonly bankId: string;
  readonly currencyCode: string;
  readonly requiredReserveMinorUnits: string;
  readonly actualReserveMinorUnits: string;
  readonly surplusOrShortfallMinorUnits: string;
  readonly shortfallMinorUnits: string;
  readonly surplusMinorUnits: string;
  readonly compliant: boolean;
}

export interface BankReserveComplianceAssessment {
  readonly currencyCode: string;
  readonly policyVersion: number | null;
  readonly reserveRatioBasisPoints: number;
  readonly banks: readonly BankReserveComplianceRow[];
  readonly totals: {
    readonly requiredReserveMinorUnits: string;
    readonly actualReserveMinorUnits: string;
    readonly shortfallMinorUnits: string;
    readonly surplusMinorUnits: string;
    readonly compliant: boolean;
  };
}

function integer(value: number, label: string, min: number, max: number): number {
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    throw new RangeError(`${label} must be an integer from ${min} to ${max}.`);
  }
  return value;
}

function text(value: unknown, label: string, max = 200): string {
  const result = String(value ?? '').trim();
  if (!result || result.length > max) throw new TypeError(`${label} is required.`);
  return result;
}

function amount(value: MinorUnitInput, label: string, { positive = false }: { positive?: boolean } = {}): bigint {
  const result = toMinorUnits(value);
  if (positive ? result <= 0n : result < 0n) {
    throw new RangeError(`${label} must be ${positive ? 'positive' : 'non-negative'}.`);
  }
  return result;
}

function roundHalfEven(numerator: bigint, denominator: bigint): bigint {
  if (denominator <= 0n) throw new RangeError('Denominator must be positive.');
  const negative = numerator < 0n;
  const absolute = negative ? -numerator : numerator;
  let quotient = absolute / denominator;
  const remainder = absolute % denominator;
  if (remainder * 2n > denominator || (remainder * 2n === denominator && quotient % 2n === 1n)) quotient++;
  return negative ? -quotient : quotient;
}

function isoTimestamp(value: unknown, label: string): string {
  const input = String(value ?? '');
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/.exec(input);
  if (!match) throw new TypeError(`${label} must be an ISO-8601 timestamp with timezone.`);
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6]);
  const calendar = new Date(Date.UTC(year, month - 1, day, hour, minute, second));
  if (calendar.getUTCFullYear() !== year || calendar.getUTCMonth() !== month - 1
      || calendar.getUTCDate() !== day || calendar.getUTCHours() !== hour
      || calendar.getUTCMinutes() !== minute || calendar.getUTCSeconds() !== second) {
    throw new TypeError(`${label} must be a valid calendar timestamp.`);
  }
  const date = new Date(input);
  if (!Number.isFinite(date.getTime())) throw new TypeError(`${label} must be a valid timestamp.`);
  return date.toISOString();
}

/**
 * Immutable policy-decision snapshot. This is a domain value, not authority to
 * mutate the production ledger or apply rates to a bank contract.
 */
export function createMonetaryPolicyDecision({
  id, version, currencyCode, previousPolicyRateBasisPoints, policyRateBasisPoints,
  reserveRatioBasisPoints, depositFacilitySpreadBasisPoints = 0,
  lendingFacilitySpreadBasisPoints = 0, effectiveAt, reason, decidedBy
}: CreateMonetaryPolicyDecisionInput): MonetaryPolicyDecision {
  const decisionId = text(id, 'Policy decision ID');
  const decisionVersion = integer(version, 'Policy decision version', 1, Number.MAX_SAFE_INTEGER);
  const currency = normalizeCurrencyCode(currencyCode);
  const previousRate = integer(previousPolicyRateBasisPoints, 'Previous policy rate', 0, MAX_RATE_BPS);
  const policyRate = integer(policyRateBasisPoints, 'Policy rate', 0, MAX_RATE_BPS);
  const reserveRatio = integer(reserveRatioBasisPoints, 'Reserve ratio', 0, 10_000);
  const depositSpread = integer(depositFacilitySpreadBasisPoints, 'Deposit facility spread', 0, MAX_RATE_BPS);
  const lendingSpread = integer(lendingFacilitySpreadBasisPoints, 'Lending facility spread', 0, MAX_RATE_BPS);
  if (depositSpread > policyRate) throw new RangeError('Deposit facility rate cannot be negative.');
  if (policyRate + lendingSpread > MAX_RATE_BPS) throw new RangeError('Lending facility rate exceeds the supported maximum.');
  const effective = isoTimestamp(effectiveAt, 'Effective time');
  const explanation = text(reason, 'Policy decision reason', 1000);
  const actor = text(decidedBy, 'Decision authority ID');
  return Object.freeze({
    id: decisionId,
    version: decisionVersion,
    currencyCode: currency,
    previousPolicyRateBasisPoints: previousRate,
    policyRateBasisPoints: policyRate,
    changeBasisPoints: policyRate - previousRate,
    reserveRatioBasisPoints: reserveRatio,
    depositFacilityRateBasisPoints: policyRate - depositSpread,
    lendingFacilityRateBasisPoints: policyRate + lendingSpread,
    effectiveAt: effective,
    reason: explanation,
    decidedBy: actor
  });
}

/**
 * Applies a bounded share of the policy-rate movement to one bank product.
 * Any floor/cap constraint is reported rather than silently discarded.
 */
export function calculatePolicyRatePassThrough({
  previousProductRateBasisPoints, previousPolicyRateBasisPoints,
  nextPolicyRateBasisPoints, passThroughBasisPoints,
  minimumProductRateBasisPoints = 0, maximumProductRateBasisPoints = MAX_RATE_BPS
}: CalculatePolicyRatePassThroughInput): PolicyRatePassThroughResult {
  const previousProductRate = integer(previousProductRateBasisPoints, 'Previous product rate', 0, MAX_RATE_BPS);
  const previousPolicyRate = integer(previousPolicyRateBasisPoints, 'Previous policy rate', 0, MAX_RATE_BPS);
  const nextPolicyRate = integer(nextPolicyRateBasisPoints, 'Next policy rate', 0, MAX_RATE_BPS);
  const passThrough = integer(passThroughBasisPoints, 'Pass-through ratio', 0, 10_000);
  const minimum = integer(minimumProductRateBasisPoints, 'Minimum product rate', 0, MAX_RATE_BPS);
  const maximum = integer(maximumProductRateBasisPoints, 'Maximum product rate', minimum, MAX_RATE_BPS);
  if (previousProductRate < minimum || previousProductRate > maximum) {
    throw new RangeError('Previous product rate is outside its configured bounds.');
  }
  const policyDelta = BigInt(nextPolicyRate - previousPolicyRate);
  const adjustment = roundHalfEven(policyDelta * BigInt(passThrough), BPS);
  const proposed = BigInt(previousProductRate) + adjustment;
  const bounded = proposed < BigInt(minimum) ? BigInt(minimum)
    : proposed > BigInt(maximum) ? BigInt(maximum) : proposed;
  return Object.freeze({
    previousProductRateBasisPoints: previousProductRate,
    policyRateChangeBasisPoints: Number(policyDelta),
    passThroughBasisPoints: passThrough,
    appliedChangeBasisPoints: Number(bounded - BigInt(previousProductRate)),
    unconstrainedRateBasisPoints: Number(proposed),
    nextProductRateBasisPoints: Number(bounded),
    constrained: bounded !== proposed
  });
}

/**
 * Calculates proposed rate updates for a bank's explicitly opted-in products.
 * It never writes catalogue rows or changes existing customer contracts.
 */
export function derivePolicyRateProductUpdates({
  decision, products
}: { readonly decision: MonetaryPolicyDecision; readonly products: readonly BankRateProductInput[] }): readonly BankRateProductUpdate[] {
  if (!decision || !Array.isArray(products)) throw new TypeError('A policy decision and product list are required.');
  if (!Number.isSafeInteger(decision.previousPolicyRateBasisPoints)
      || !Number.isSafeInteger(decision.policyRateBasisPoints)
      || !decision.currencyCode) throw new TypeError('Policy decision snapshot is invalid.');
  const currencyCode = normalizeCurrencyCode(decision.currencyCode);
  const seen = new Set<string>();
  const updates = products.map(product => {
    const productId = text(product?.productId, 'Bank product ID');
    if (seen.has(productId)) throw new TypeError('Bank product IDs must be unique.');
    seen.add(productId);
    const productCurrency = normalizeCurrencyCode(product.currencyCode);
    if (productCurrency !== currencyCode) throw new TypeError('Policy decision and bank product currencies must match.');
    const productType = String(product.productType ?? '');
    if (!['deposit', 'loan'].includes(productType)) throw new TypeError('Bank product type must be deposit or loan.');
    const result = calculatePolicyRatePassThrough({
      previousProductRateBasisPoints: product.annualRateBasisPoints,
      previousPolicyRateBasisPoints: decision.previousPolicyRateBasisPoints,
      nextPolicyRateBasisPoints: decision.policyRateBasisPoints,
      passThroughBasisPoints: product.passThroughBasisPoints,
      minimumProductRateBasisPoints: product.minimumProductRateBasisPoints ?? 0,
      maximumProductRateBasisPoints: product.maximumProductRateBasisPoints ?? MAX_RATE_BPS
    });
    return Object.freeze({
      productId,
      productType: productType as PolicyProductType,
      currencyCode,
      previousRateBasisPoints: result.previousProductRateBasisPoints,
      nextRateBasisPoints: result.nextProductRateBasisPoints,
      appliedChangeBasisPoints: result.appliedChangeBasisPoints,
      constrained: result.constrained
    });
  });
  return Object.freeze(updates.sort((a, b) => a.productId.localeCompare(b.productId)));
}

/** Purchase injects liquidity; sale absorbs liquidity. Amounts are minor units. */
export function calculateOpenMarketOperation({
  operation, amountMinorUnits
}: CalculateOpenMarketOperationInput): OpenMarketOperationResult {
  const value = amount(amountMinorUnits, 'Operation amount', { positive: true });
  if (!['purchase', 'sale'].includes(operation)) throw new TypeError('Operation must be purchase or sale.');
  const liquidityDelta = operation === 'purchase' ? value : -value;
  return Object.freeze({
    operation,
    amountMinorUnits: value.toString(),
    bankingSystemLiquidityDeltaMinorUnits: liquidityDelta.toString(),
    direction: operation === 'purchase' ? 'inject' : 'absorb'
  });
}

/** Exact simple-interest quote for a simulated standing liquidity facility. */
export function calculateStandingFacilityQuote({
  principalMinorUnits, annualRateBasisPoints, termDays,
  dayCountBasis = 365, feeBasisPoints = 0
}: CalculateStandingFacilityQuoteInput): StandingFacilityQuote {
  const principal = amount(principalMinorUnits, 'Facility principal', { positive: true });
  const rate = integer(annualRateBasisPoints, 'Annual facility rate', 0, MAX_RATE_BPS);
  const days = integer(termDays, 'Facility term days', 1, 3650);
  if (!DAY_BASES.has(dayCountBasis)) throw new RangeError('Day-count basis must be 360, 365 or 366.');
  const feeRate = integer(feeBasisPoints, 'Facility fee', 0, 10_000);
  const interest = roundHalfEven(principal * BigInt(rate) * BigInt(days), BPS * BigInt(dayCountBasis));
  const fee = roundHalfEven(principal * BigInt(feeRate), BPS);
  return Object.freeze({
    principalMinorUnits: principal.toString(),
    interestMinorUnits: interest.toString(),
    feeMinorUnits: fee.toString(),
    totalRepaymentMinorUnits: (principal + interest + fee).toString(),
    termDays: days,
    dayCountBasis
  });
}

/**
 * Computes a currency-scoped, ledger-input reserve assessment for banks.
 * The caller must supply balances and liabilities derived from posted ledger
 * entries; this function never treats catalogue figures as financial assets.
 */
export function assessBankReserveCompliance({
  decision, bankPositions
}: AssessBankReserveComplianceInput): BankReserveComplianceAssessment {
  if (!decision || !Array.isArray(bankPositions)) {
    throw new TypeError('A central-bank policy decision and bank positions are required.');
  }
  const currencyCode = normalizeCurrencyCode(decision.currencyCode);
  const reserveRatioBasisPoints = integer(
    decision.reserveRatioBasisPoints, 'Policy reserve ratio', 0, 10_000
  );
  const seen = new Set<string>();
  let totalRequired = 0n;
  let totalActual = 0n;
  let totalShortfall = 0n;
  let totalSurplus = 0n;

  const banks = bankPositions.map(position => {
    const bankId = text(position?.bankId, 'Bank ID');
    if (seen.has(bankId)) throw new TypeError('Bank IDs must be unique in a reserve assessment.');
    seen.add(bankId);
    if (normalizeCurrencyCode(position.currencyCode) !== currencyCode) {
      throw new TypeError('Policy decision and bank position currencies must match.');
    }
    const result: ReserveRequirement = calculateReserveRequirement({
      depositLiabilitiesMinorUnits: position.depositLiabilitiesMinorUnits,
      reserveRatioBasisPoints,
      reserveBalanceMinorUnits: position.reserveBalanceMinorUnits
    });
    const shortfall = result.surplusOrShortfallMinorUnits < 0n
      ? -result.surplusOrShortfallMinorUnits : 0n;
    const surplus = result.surplusOrShortfallMinorUnits > 0n
      ? result.surplusOrShortfallMinorUnits : 0n;
    totalRequired += result.requiredReserveMinorUnits;
    totalActual += result.actualReserveMinorUnits;
    totalShortfall += shortfall;
    totalSurplus += surplus;
    return Object.freeze({
      bankId,
      currencyCode,
      requiredReserveMinorUnits: result.requiredReserveMinorUnits.toString(),
      actualReserveMinorUnits: result.actualReserveMinorUnits.toString(),
      surplusOrShortfallMinorUnits: result.surplusOrShortfallMinorUnits.toString(),
      shortfallMinorUnits: shortfall.toString(),
      surplusMinorUnits: surplus.toString(),
      compliant: result.compliant
    });
  }).sort((a, b) => a.bankId.localeCompare(b.bankId));

  return Object.freeze({
    currencyCode,
    policyVersion: decision.version ?? null,
    reserveRatioBasisPoints,
    banks: Object.freeze(banks),
    totals: Object.freeze({
      requiredReserveMinorUnits: totalRequired.toString(),
      actualReserveMinorUnits: totalActual.toString(),
      shortfallMinorUnits: totalShortfall.toString(),
      surplusMinorUnits: totalSurplus.toString(),
      compliant: totalShortfall === 0n
    })
  });
}
