import { calculateDepositMaturity, createDepositProduct } from './banking.js';
import type { DepositProduct, DepositProductInput } from './banking.js';
import { normalizeCurrencyCode, toMinorUnits } from './money.js';

type MinorUnitInput = bigint | number | string;
type TimestampInput = Date | number | string;

export type LoanApplicationDecision = 'manual_review_or_decline' | 'within_policy';
export type LoanApplicationReason = 'debt_service_ratio_exceeded' | 'insufficient_monthly_surplus';

export interface AssessLoanApplicationInput {
  monthlyIncomeMinorUnits: MinorUnitInput;
  monthlyLivingCostsMinorUnits?: MinorUnitInput;
  existingDebtPaymentsMinorUnits?: MinorUnitInput;
  proposedPaymentMinorUnits: MinorUnitInput;
  maximumDebtServiceRatioBasisPoints?: number;
  minimumMonthlySurplusMinorUnits?: MinorUnitInput;
}

export interface LoanApplicationAssessment {
  readonly decision: LoanApplicationDecision;
  readonly approvedByThisCheck: boolean;
  readonly monthlyIncomeMinorUnits: bigint;
  readonly monthlyDebtPaymentsMinorUnits: bigint;
  readonly debtServiceRatioBasisPoints: number;
  readonly disposableAfterNewLoanMinorUnits: bigint;
  readonly reasons: readonly LoanApplicationReason[];
}

export interface PaymentCalendarInstallmentInput {
  sequence?: number;
  dueAt: TimestampInput;
  totalMinorUnits: MinorUnitInput;
}

export interface BuildPaymentCalendarInput {
  contractId: string;
  installments: readonly PaymentCalendarInstallmentInput[];
  paidThroughSequence?: number;
  asOf?: TimestampInput;
}

export type PaymentCalendarStatus = 'paid' | 'overdue' | 'due_today' | 'upcoming';

export interface PaymentCalendarEntry {
  readonly contractId: string;
  readonly sequence: number;
  readonly dueAt: string;
  readonly status: PaymentCalendarStatus;
  readonly amountMinorUnits: string;
}

export interface CalculateReserveRequirementInput {
  depositLiabilitiesMinorUnits: MinorUnitInput;
  reserveRatioBasisPoints: number;
  reserveBalanceMinorUnits: MinorUnitInput;
}

export interface ReserveRequirement {
  readonly requiredReserveMinorUnits: bigint;
  readonly actualReserveMinorUnits: bigint;
  readonly surplusOrShortfallMinorUnits: bigint;
  readonly compliant: boolean;
}

export interface CalculateRefinancingCapacityInput {
  eligibleCollateralMinorUnits: MinorUnitInput;
  collateralHaircutBasisPoints: number;
  facilityLimitMinorUnits: MinorUnitInput;
  requestedMinorUnits: MinorUnitInput;
}

export interface RefinancingCapacity {
  readonly haircutAdjustedCollateralMinorUnits: bigint;
  readonly availableCapacityMinorUnits: bigint;
  readonly approvedMinorUnits: bigint;
  readonly shortfallMinorUnits: bigint;
  readonly fullyCovered: boolean;
}

export interface CalculateTreasuryBondCashflowsInput {
  faceMinorUnits: MinorUnitInput;
  annualCouponRateBasisPoints: number;
  couponPaymentsPerYear?: number;
  periodsRemaining: number;
  firstPaymentAt: TimestampInput;
}

export interface TreasuryBondCashflow {
  readonly sequence: number;
  readonly dueAt: string;
  readonly couponMinorUnits: string;
  readonly principalMinorUnits: string;
  readonly totalMinorUnits: string;
}

export interface TreasuryBondCashflows {
  readonly faceMinorUnits: string;
  readonly totalCouponMinorUnits: string;
  readonly totalRedemptionMinorUnits: string;
  readonly cashflows: readonly TreasuryBondCashflow[];
}

export interface CalculateExchangeFeeInput {
  notionalMinorUnits: MinorUnitInput;
  feeBasisPoints: number;
  minimumFeeMinorUnits?: MinorUnitInput;
  maximumFeeMinorUnits?: MinorUnitInput | null;
}

export interface ExchangeFee {
  readonly notionalMinorUnits: bigint;
  readonly feeMinorUnits: bigint;
}

export interface ShareholderInput {
  ownerId: string;
  shares: MinorUnitInput;
}

export interface DistributeDividendInput {
  distributableProfitMinorUnits: MinorUnitInput;
  payoutRatioBasisPoints: number;
  shareholders: readonly ShareholderInput[];
}

export interface DividendAllocation {
  readonly ownerId: string;
  readonly dividendMinorUnits: string;
}

export interface DividendDistribution {
  readonly totalDividendMinorUnits: string;
  readonly retainedProfitMinorUnits: string;
  readonly allocations: readonly DividendAllocation[];
}

export interface InterbankTransferInput {
  id: string;
  fromBankId: string;
  toBankId: string;
  currencyCode: string;
  amountMinorUnits: MinorUnitInput;
}

export interface NetInterbankPosition {
  readonly bankId: string;
  readonly currencyCode: string;
  readonly netMinorUnits: string;
}

export interface CalculateBankRiskMetricsInput {
  liquidAssetsMinorUnits: MinorUnitInput;
  stressedNetOutflows30dMinorUnits: MinorUnitInput;
  regulatoryCapitalMinorUnits: MinorUnitInput;
  riskWeightedAssetsMinorUnits: MinorUnitInput;
  nonPerformingLoansMinorUnits: MinorUnitInput;
  grossLoansMinorUnits: MinorUnitInput;
  largestDepositorMinorUnits: MinorUnitInput;
  totalDepositsMinorUnits: MinorUnitInput;
}

export type BankRiskWarning =
  | 'liquidity_coverage_below_100_percent'
  | 'capital_adequacy_below_8_percent'
  | 'non_performing_loans_above_5_percent'
  | 'largest_depositor_above_20_percent';

export interface BankRiskMetrics {
  readonly liquidityCoverageRatioBasisPoints: number | null;
  readonly capitalAdequacyRatioBasisPoints: number | null;
  readonly nonPerformingLoanRatioBasisPoints: number | null;
  readonly largestDepositorConcentrationBasisPoints: number | null;
  readonly liquiditySurplusMinorUnits: string;
  readonly warnings: readonly BankRiskWarning[];
}

export interface CalculateDepositSettlementInput {
  product: DepositProduct | DepositProductInput;
  principalMinorUnits: MinorUnitInput;
  openedAt: TimestampInput;
  closedAt: TimestampInput;
}

export interface DepositSettlement {
  readonly currencyCode: string;
  readonly principalMinorUnits: string;
  readonly accruedInterestMinorUnits: string;
  readonly earlyWithdrawalPenaltyMinorUnits: string;
  readonly payoutMinorUnits: string;
  readonly elapsedDays: number;
  readonly earlyWithdrawal: boolean;
}

export interface CalculateLoanLateFeeInput {
  overdueBaseMinorUnits: MinorUnitInput;
  lateFeeBasisPoints: number;
  maximumLateFeeMinorUnits: MinorUnitInput;
}

const BPS = 10_000n;

interface AsMinorOptions {
  positive?: boolean;
}

function asMinor(value: MinorUnitInput, label: string, { positive = false }: AsMinorOptions = {}): bigint {
  const amount = toMinorUnits(value);
  if (positive ? amount <= 0n : amount < 0n) {
    throw new RangeError(`${label} must be ${positive ? 'positive' : 'non-negative'}.`);
  }
  return amount;
}

function boundedInteger(value: number, label: string, min: number, max: number): number {
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    throw new RangeError(`${label} must be an integer from ${min} to ${max}.`);
  }
  return value;
}

function roundHalfEven(numerator: bigint, denominator: bigint): bigint {
  if (denominator <= 0n) throw new RangeError('Denominator must be positive.');
  const sign = numerator < 0n ? -1n : 1n;
  const absolute = numerator < 0n ? -numerator : numerator;
  let quotient = absolute / denominator;
  const remainder = absolute % denominator;
  if (remainder * 2n > denominator || (remainder * 2n === denominator && quotient % 2n === 1n)) quotient++;
  return quotient * sign;
}

function floorDiv(numerator: bigint, denominator: bigint): bigint {
  return numerator / denominator;
}

function ratioBps(numerator: bigint, denominator: bigint): number | null {
  return denominator === 0n ? null : Number((numerator * BPS) / denominator);
}

export function assessLoanApplication({
  monthlyIncomeMinorUnits,
  monthlyLivingCostsMinorUnits = 0n,
  existingDebtPaymentsMinorUnits = 0n,
  proposedPaymentMinorUnits,
  maximumDebtServiceRatioBasisPoints = 4_500,
  minimumMonthlySurplusMinorUnits = 0n
}: AssessLoanApplicationInput): LoanApplicationAssessment {
  const income = asMinor(monthlyIncomeMinorUnits, 'Monthly income', { positive: true });
  const costs = asMinor(monthlyLivingCostsMinorUnits, 'Monthly living costs');
  const existing = asMinor(existingDebtPaymentsMinorUnits, 'Existing debt payments');
  const proposed = asMinor(proposedPaymentMinorUnits, 'Proposed payment', { positive: true });
  const surplusFloor = asMinor(minimumMonthlySurplusMinorUnits, 'Minimum surplus');
  boundedInteger(maximumDebtServiceRatioBasisPoints, 'Maximum debt-service ratio', 1, 10_000);
  const totalDebt = existing + proposed;
  const ratio = ratioBps(totalDebt, income);
  const disposableBeforeNewLoan = income - costs - existing;
  const disposableAfterNewLoan = disposableBeforeNewLoan - proposed;
  const reasons: LoanApplicationReason[] = [];
  if (ratio !== null && ratio > maximumDebtServiceRatioBasisPoints) reasons.push('debt_service_ratio_exceeded');
  if (disposableAfterNewLoan < surplusFloor) reasons.push('insufficient_monthly_surplus');
  return Object.freeze({
    decision: reasons.length ? 'manual_review_or_decline' : 'within_policy',
    approvedByThisCheck: reasons.length === 0,
    monthlyIncomeMinorUnits: income,
    monthlyDebtPaymentsMinorUnits: totalDebt,
    debtServiceRatioBasisPoints: ratio ?? 0,
    disposableAfterNewLoanMinorUnits: disposableAfterNewLoan,
    reasons: Object.freeze(reasons)
  });
}

export function buildPaymentCalendar({
  contractId,
  installments,
  paidThroughSequence = 0,
  asOf = new Date().toISOString()
}: BuildPaymentCalendarInput): readonly PaymentCalendarEntry[] {
  const id = String(contractId ?? '').trim();
  if (!id) throw new TypeError('Contract ID is required.');
  if (!Array.isArray(installments)) throw new TypeError('Installments must be an array.');
  boundedInteger(paidThroughSequence, 'Paid-through sequence', 0, installments.length);
  const now = new Date(asOf instanceof Date ? asOf.getTime() : asOf);
  if (!Number.isFinite(now.getTime())) throw new TypeError('Calendar reference date is invalid.');
  const today = now.toISOString().slice(0, 10);
  return Object.freeze(installments.map((item, index) => {
    const sequence = Number(item.sequence ?? index + 1);
    boundedInteger(sequence, 'Installment sequence', 1, 10_000);
    const due = new Date(item.dueAt instanceof Date ? item.dueAt.getTime() : item.dueAt);
    if (!Number.isFinite(due.getTime())) throw new TypeError('Installment due date is invalid.');
    const dueDate = due.toISOString().slice(0, 10);
    const status: PaymentCalendarStatus = sequence <= paidThroughSequence ? 'paid'
      : dueDate < today ? 'overdue'
      : dueDate === today ? 'due_today' : 'upcoming';
    return Object.freeze({
      contractId: id,
      sequence,
      dueAt: due.toISOString(),
      status,
      amountMinorUnits: asMinor(item.totalMinorUnits, 'Installment amount', { positive: true }).toString()
    });
  }));
}

export function calculateReserveRequirement({
  depositLiabilitiesMinorUnits,
  reserveRatioBasisPoints,
  reserveBalanceMinorUnits
}: CalculateReserveRequirementInput): ReserveRequirement {
  const liabilities = asMinor(depositLiabilitiesMinorUnits, 'Deposit liabilities');
  const reserves = asMinor(reserveBalanceMinorUnits, 'Reserve balance');
  boundedInteger(reserveRatioBasisPoints, 'Reserve ratio', 0, 10_000);
  const required = (liabilities * BigInt(reserveRatioBasisPoints) + BPS - 1n) / BPS;
  return Object.freeze({
    requiredReserveMinorUnits: required,
    actualReserveMinorUnits: reserves,
    surplusOrShortfallMinorUnits: reserves - required,
    compliant: reserves >= required
  });
}

export function calculateRefinancingCapacity({
  eligibleCollateralMinorUnits,
  collateralHaircutBasisPoints,
  facilityLimitMinorUnits,
  requestedMinorUnits
}: CalculateRefinancingCapacityInput): RefinancingCapacity {
  const collateral = asMinor(eligibleCollateralMinorUnits, 'Eligible collateral');
  const facility = asMinor(facilityLimitMinorUnits, 'Facility limit');
  const requested = asMinor(requestedMinorUnits, 'Requested refinancing');
  boundedInteger(collateralHaircutBasisPoints, 'Collateral haircut', 0, 10_000);
  const collateralValue = floorDiv(collateral * BigInt(10_000 - collateralHaircutBasisPoints), BPS);
  const available = collateralValue < facility ? collateralValue : facility;
  const approved = requested < available ? requested : available;
  return Object.freeze({
    haircutAdjustedCollateralMinorUnits: collateralValue,
    availableCapacityMinorUnits: available,
    approvedMinorUnits: approved,
    shortfallMinorUnits: requested - approved,
    fullyCovered: requested <= available
  });
}

function addUtcMonths(value: TimestampInput, months: number): string {
  const date = new Date(value instanceof Date ? value.getTime() : value);
  if (!Number.isFinite(date.getTime())) throw new TypeError('First coupon date is invalid.');
  const month = date.getUTCMonth() + months;
  const year = date.getUTCFullYear() + Math.floor(month / 12);
  const normalizedMonth = ((month % 12) + 12) % 12;
  const day = Math.min(date.getUTCDate(), new Date(Date.UTC(year, normalizedMonth + 1, 0)).getUTCDate());
  return new Date(Date.UTC(
    year,
    normalizedMonth,
    day,
    date.getUTCHours(),
    date.getUTCMinutes(),
    date.getUTCSeconds()
  )).toISOString();
}

export function calculateTreasuryBondCashflows({
  faceMinorUnits,
  annualCouponRateBasisPoints,
  couponPaymentsPerYear = 2,
  periodsRemaining,
  firstPaymentAt
}: CalculateTreasuryBondCashflowsInput): TreasuryBondCashflows {
  const face = asMinor(faceMinorUnits, 'Bond face value', { positive: true });
  boundedInteger(annualCouponRateBasisPoints, 'Annual coupon rate', 0, 100_000);
  boundedInteger(couponPaymentsPerYear, 'Coupon frequency', 1, 12);
  if (12 % couponPaymentsPerYear !== 0) throw new RangeError('Coupon frequency must divide 12 months.');
  boundedInteger(periodsRemaining, 'Remaining coupon periods', 1, 1200);
  const periodMonths = 12 / couponPaymentsPerYear;
  const coupon = roundHalfEven(face * BigInt(annualCouponRateBasisPoints), BPS * BigInt(couponPaymentsPerYear));
  const cashflows: TreasuryBondCashflow[] = Array.from({ length: periodsRemaining }, (_, index) => Object.freeze({
    sequence: index + 1,
    dueAt: addUtcMonths(firstPaymentAt, periodMonths * index),
    couponMinorUnits: coupon.toString(),
    principalMinorUnits: index === periodsRemaining - 1 ? face.toString() : '0',
    totalMinorUnits: (coupon + (index === periodsRemaining - 1 ? face : 0n)).toString()
  }));
  return Object.freeze({
    faceMinorUnits: face.toString(),
    totalCouponMinorUnits: (coupon * BigInt(periodsRemaining)).toString(),
    totalRedemptionMinorUnits: (face + coupon * BigInt(periodsRemaining)).toString(),
    cashflows: Object.freeze(cashflows)
  });
}

export function calculateExchangeFee({
  notionalMinorUnits,
  feeBasisPoints,
  minimumFeeMinorUnits = 0n,
  maximumFeeMinorUnits = null
}: CalculateExchangeFeeInput): ExchangeFee {
  const notional = asMinor(notionalMinorUnits, 'Trade notional', { positive: true });
  const minimum = asMinor(minimumFeeMinorUnits, 'Minimum fee');
  const maximum = maximumFeeMinorUnits == null ? null : asMinor(maximumFeeMinorUnits, 'Maximum fee');
  boundedInteger(feeBasisPoints, 'Exchange fee rate', 0, 10_000);
  if (maximum !== null && maximum < minimum) throw new RangeError('Maximum fee cannot be below minimum fee.');
  let fee = roundHalfEven(notional * BigInt(feeBasisPoints), BPS);
  if (fee < minimum) fee = minimum;
  if (maximum !== null && fee > maximum) fee = maximum;
  return Object.freeze({ notionalMinorUnits: notional, feeMinorUnits: fee });
}

interface NormalizedShareholder {
  ownerId: string;
  shares: bigint;
}

interface DividendRemainderRow {
  ownerId: string;
  dividendMinorUnits: bigint;
  remainder: bigint;
}

export function distributeDividend({
  distributableProfitMinorUnits,
  payoutRatioBasisPoints,
  shareholders
}: DistributeDividendInput): DividendDistribution {
  const profit = asMinor(distributableProfitMinorUnits, 'Distributable profit');
  boundedInteger(payoutRatioBasisPoints, 'Dividend payout ratio', 0, 10_000);
  if (!Array.isArray(shareholders) || shareholders.length === 0) throw new TypeError('Shareholders are required.');
  const seen = new Set<string>();
  const normalized: NormalizedShareholder[] = shareholders.map(holder => {
    const id = String(holder.ownerId ?? '').trim();
    if (!id || seen.has(id)) throw new TypeError('Shareholder IDs must be unique and non-empty.');
    seen.add(id);
    return { ownerId: id, shares: asMinor(holder.shares, 'Share count', { positive: true }) };
  });
  const totalShares = normalized.reduce((sum, holder) => sum + holder.shares, 0n);
  const pool = roundHalfEven(profit * BigInt(payoutRatioBasisPoints), BPS);
  const rows: DividendRemainderRow[] = normalized.map(holder => {
    const numerator = pool * holder.shares;
    return {
      ownerId: holder.ownerId,
      dividendMinorUnits: numerator / totalShares,
      remainder: numerator % totalShares
    };
  });
  let remainder = pool - rows.reduce((sum, row) => sum + row.dividendMinorUnits, 0n);
  rows.sort((a, b) => a.remainder === b.remainder
    ? a.ownerId.localeCompare(b.ownerId)
    : a.remainder > b.remainder ? -1 : 1);
  for (let index = 0; remainder > 0n; index++, remainder--) rows[index]!.dividendMinorUnits++;
  const allocations = rows.map(({ ownerId, dividendMinorUnits }) => Object.freeze({
    ownerId,
    dividendMinorUnits: dividendMinorUnits.toString()
  }));
  return Object.freeze({
    totalDividendMinorUnits: pool.toString(),
    retainedProfitMinorUnits: (profit - pool).toString(),
    allocations: Object.freeze(allocations)
  });
}

export function netInterbankTransfers(transfers: readonly InterbankTransferInput[]): readonly NetInterbankPosition[] {
  if (!Array.isArray(transfers)) throw new TypeError('Transfers must be an array.');
  const seen = new Set<string>();
  const positions = new Map<string, bigint>();
  for (const transfer of transfers) {
    const id = String(transfer.id ?? '').trim();
    const from = String(transfer.fromBankId ?? '').trim();
    const to = String(transfer.toBankId ?? '').trim();
    const currency = normalizeCurrencyCode(transfer.currencyCode);
    const amount = asMinor(transfer.amountMinorUnits, 'Interbank amount', { positive: true });
    if (!id || seen.has(id) || !from || !to || from === to) {
      throw new TypeError('Interbank transfer identity or parties are invalid.');
    }
    seen.add(id);
    const deltas: readonly (readonly [string, bigint])[] = [[from, -amount], [to, amount]];
    for (const [bank, delta] of deltas) {
      const key = bank + ':' + currency;
      positions.set(key, (positions.get(key) || 0n) + delta);
    }
  }
  const result: NetInterbankPosition[] = [...positions.entries()].map(([key, netMinorUnits]) => {
    const split = key.lastIndexOf(':');
    return Object.freeze({
      bankId: key.slice(0, split),
      currencyCode: key.slice(split + 1),
      netMinorUnits: netMinorUnits.toString()
    });
  }).sort((a, b) => a.currencyCode.localeCompare(b.currencyCode) || a.bankId.localeCompare(b.bankId));
  const sums = new Map<string, bigint>();
  for (const row of result) sums.set(row.currencyCode, (sums.get(row.currencyCode) || 0n) + BigInt(row.netMinorUnits));
  if ([...sums.values()].some(value => value !== 0n)) throw new Error('Interbank net positions are not balanced.');
  return Object.freeze(result);
}

export function calculateBankRiskMetrics({
  liquidAssetsMinorUnits,
  stressedNetOutflows30dMinorUnits,
  regulatoryCapitalMinorUnits,
  riskWeightedAssetsMinorUnits,
  nonPerformingLoansMinorUnits,
  grossLoansMinorUnits,
  largestDepositorMinorUnits,
  totalDepositsMinorUnits
}: CalculateBankRiskMetricsInput): BankRiskMetrics {
  const liquid = asMinor(liquidAssetsMinorUnits, 'Liquid assets');
  const outflows = asMinor(stressedNetOutflows30dMinorUnits, 'Stressed outflows');
  const capital = asMinor(regulatoryCapitalMinorUnits, 'Regulatory capital');
  const rwa = asMinor(riskWeightedAssetsMinorUnits, 'Risk-weighted assets');
  const npl = asMinor(nonPerformingLoansMinorUnits, 'Non-performing loans');
  const loans = asMinor(grossLoansMinorUnits, 'Gross loans');
  const largest = asMinor(largestDepositorMinorUnits, 'Largest depositor');
  const deposits = asMinor(totalDepositsMinorUnits, 'Total deposits');
  if (npl > loans || largest > deposits) throw new RangeError('Risk metric numerator exceeds its denominator.');
  const warnings: BankRiskWarning[] = [
    ...(outflows > 0n && liquid * BPS < outflows * 10_000n ? ['liquidity_coverage_below_100_percent' as const] : []),
    ...(rwa > 0n && capital * 10_000n < rwa * 800n ? ['capital_adequacy_below_8_percent' as const] : []),
    ...(loans > 0n && npl * 10_000n > loans * 500n ? ['non_performing_loans_above_5_percent' as const] : []),
    ...(deposits > 0n && largest * 10_000n > deposits * 2_000n ? ['largest_depositor_above_20_percent' as const] : [])
  ];
  return Object.freeze({
    liquidityCoverageRatioBasisPoints: ratioBps(liquid, outflows),
    capitalAdequacyRatioBasisPoints: ratioBps(capital, rwa),
    nonPerformingLoanRatioBasisPoints: ratioBps(npl, loans),
    largestDepositorConcentrationBasisPoints: ratioBps(largest, deposits),
    liquiditySurplusMinorUnits: (liquid - outflows).toString(),
    warnings: Object.freeze(warnings)
  });
}

export function calculateDepositSettlement({
  product,
  principalMinorUnits,
  openedAt,
  closedAt
}: CalculateDepositSettlementInput): DepositSettlement {
  const opened = new Date(openedAt instanceof Date ? openedAt.getTime() : openedAt);
  const closed = new Date(closedAt instanceof Date ? closedAt.getTime() : closedAt);
  if (!Number.isFinite(opened.getTime()) || !Number.isFinite(closed.getTime()) || closed < opened) {
    throw new TypeError('Deposit contract dates are invalid.');
  }
  const definition = createDepositProduct(product);
  const termDays = boundedInteger(definition.termDays, 'Deposit term days', 1, 3650);
  const elapsedMilliseconds = closed.getTime() - opened.getTime();
  const termMilliseconds = termDays * 86_400_000;
  if (elapsedMilliseconds > termMilliseconds) {
    throw new RangeError('Deposit settlement date exceeds the contract term.');
  }
  const elapsedDays = Math.floor(elapsedMilliseconds / 86_400_000);
  const early = elapsedDays < definition.termDays;
  if (early && !definition.earlyWithdrawalAllowed) throw new Error('Early deposit withdrawal is not permitted.');
  const accrued = calculateDepositMaturity(definition, principalMinorUnits, elapsedDays);
  const penalty = early
    ? roundHalfEven(accrued.interestMinorUnits * BigInt(definition.earlyWithdrawalPenaltyBasisPoints), BPS)
    : 0n;
  return Object.freeze({
    currencyCode: accrued.currencyCode,
    principalMinorUnits: accrued.principalMinorUnits.toString(),
    accruedInterestMinorUnits: accrued.interestMinorUnits.toString(),
    earlyWithdrawalPenaltyMinorUnits: penalty.toString(),
    payoutMinorUnits: (accrued.maturityMinorUnits - penalty).toString(),
    elapsedDays,
    earlyWithdrawal: early
  });
}

export function calculateLoanLateFee({
  overdueBaseMinorUnits,
  lateFeeBasisPoints,
  maximumLateFeeMinorUnits
}: CalculateLoanLateFeeInput): bigint {
  const base = asMinor(overdueBaseMinorUnits, 'Overdue base');
  const maximum = asMinor(maximumLateFeeMinorUnits, 'Maximum late fee');
  boundedInteger(lateFeeBasisPoints, 'Late fee rate', 0, 10_000);
  const calculated = roundHalfEven(base * BigInt(lateFeeBasisPoints), BPS);
  return calculated > maximum ? maximum : calculated;
}
