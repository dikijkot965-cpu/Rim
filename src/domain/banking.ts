import { normalizeCurrencyCode, toMinorUnits } from './money.js';

type MinorUnitInput = bigint | number | string;
type TimestampInput = Date | number | string;

export type BankingProductStatus = 'draft' | 'active' | 'paused' | 'retired';
export type DepositCompounding = 'simple' | 'daily';
export type LoanRepaymentMethod = 'annuity' | 'equal_principal';
export type DayCountBasis = 360 | 365 | 366;

export interface DepositProductInput {
  id: string;
  bankId: string;
  currencyCode: string;
  minimumPrincipalMinorUnits: MinorUnitInput;
  maximumPrincipalMinorUnits: MinorUnitInput;
  annualRateBasisPoints: number;
  termDays: number;
  dayCountBasis?: DayCountBasis;
  compounding?: DepositCompounding;
  earlyWithdrawalAllowed?: boolean;
  earlyWithdrawalPenaltyBasisPoints?: number;
  status?: BankingProductStatus;
}

export interface DepositProduct {
  readonly id: string;
  readonly bankId: string;
  readonly currencyCode: string;
  readonly minimumPrincipalMinorUnits: bigint;
  readonly maximumPrincipalMinorUnits: bigint;
  readonly annualRateBasisPoints: number;
  readonly termDays: number;
  readonly dayCountBasis: DayCountBasis;
  readonly compounding: DepositCompounding;
  readonly earlyWithdrawalAllowed: boolean;
  readonly earlyWithdrawalPenaltyBasisPoints: number;
  readonly status: BankingProductStatus;
}

export interface DepositMaturity {
  readonly currencyCode: string;
  readonly principalMinorUnits: bigint;
  readonly interestMinorUnits: bigint;
  readonly maturityMinorUnits: bigint;
  readonly accrualDays: number;
  readonly compounding: DepositCompounding;
}

export interface LoanProductInput {
  id: string;
  bankId: string;
  currencyCode: string;
  minimumPrincipalMinorUnits: MinorUnitInput;
  maximumPrincipalMinorUnits: MinorUnitInput;
  annualRateBasisPoints: number;
  termMonths: number;
  repaymentMethod?: LoanRepaymentMethod;
  originationFeeBasisPoints?: number;
  earlyRepaymentAllowed?: boolean;
  lateFeeBasisPoints?: number;
  maximumLateFeeMinorUnits?: MinorUnitInput;
  status?: BankingProductStatus;
}

export interface LoanProduct {
  readonly id: string;
  readonly bankId: string;
  readonly currencyCode: string;
  readonly minimumPrincipalMinorUnits: bigint;
  readonly maximumPrincipalMinorUnits: bigint;
  readonly annualRateBasisPoints: number;
  readonly termMonths: number;
  readonly repaymentMethod: LoanRepaymentMethod;
  readonly originationFeeBasisPoints: number;
  readonly earlyRepaymentAllowed: boolean;
  readonly lateFeeBasisPoints: number;
  readonly maximumLateFeeMinorUnits: bigint;
  readonly status: BankingProductStatus;
}

export interface LoanInstallment {
  readonly sequence: number;
  readonly dueAt: string;
  readonly principalMinorUnits: bigint;
  readonly interestMinorUnits: bigint;
  readonly totalMinorUnits: bigint;
  readonly remainingPrincipalMinorUnits: bigint;
}

export interface LoanSchedule {
  readonly currencyCode: string;
  readonly principalMinorUnits: bigint;
  readonly repaymentMethod: LoanRepaymentMethod;
  readonly actualTermMonths: number;
  readonly scheduledPaymentMinorUnits: bigint | null;
  readonly scheduledPrincipalMinorUnits: bigint | null;
  readonly originationFeeMinorUnits: bigint;
  readonly netDisbursementMinorUnits: bigint;
  readonly totalInterestMinorUnits: bigint;
  readonly totalRepaymentMinorUnits: bigint;
  readonly totalBorrowingCostMinorUnits: bigint;
  readonly installments: readonly LoanInstallment[];
}

export interface LoanRepaymentInput {
  paymentMinorUnits: MinorUnitInput;
  feesDueMinorUnits?: MinorUnitInput;
  penaltiesDueMinorUnits?: MinorUnitInput;
  interestDueMinorUnits?: MinorUnitInput;
  principalOutstandingMinorUnits: MinorUnitInput;
}

export interface LoanRepaymentAllocation {
  readonly appliedToFeesMinorUnits: bigint;
  readonly appliedToPenaltiesMinorUnits: bigint;
  readonly appliedToInterestMinorUnits: bigint;
  readonly appliedToPrincipalMinorUnits: bigint;
  readonly unappliedMinorUnits: bigint;
  readonly totalAppliedMinorUnits: bigint;
}

type RepaymentBucket = 'fees' | 'penalties' | 'interest' | 'principal';

const RATE_DENOMINATOR = 10_000n;
const MONTHLY_DAY_COUNT = 12n;
const ALLOWED_DAY_BASES: ReadonlySet<DayCountBasis> = new Set([360, 365, 366]);

function requiredText(value: unknown, label: string, max = 128): string {
  const text = String(value ?? '').trim();
  if (!text || text.length > max) throw new TypeError(`${label} must contain 1–${max} characters.`);
  return text;
}

function integer(value: number, label: string, min: number, max: number): number {
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    throw new RangeError(`${label} must be an integer between ${min} and ${max}.`);
  }
  return value;
}

function nonNegative(value: MinorUnitInput, label: string): bigint {
  const result = toMinorUnits(value);
  if (result < 0n) throw new RangeError(`${label} cannot be negative.`);
  return result;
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

function roundHalfEven(numerator: bigint, denominator: bigint): bigint {
  if (denominator <= 0n) throw new RangeError('Rounding denominator must be positive.');
  const negative = numerator < 0n;
  const absolute = negative ? -numerator : numerator;
  let quotient = absolute / denominator;
  const remainder = absolute % denominator;
  if (remainder * 2n > denominator || (remainder * 2n === denominator && quotient % 2n === 1n)) quotient++;
  return negative ? -quotient : quotient;
}

function ceilDiv(numerator: bigint, denominator: bigint): bigint {
  if (numerator < 0n || denominator <= 0n) throw new RangeError('ceilDiv requires a non-negative numerator and positive denominator.');
  return (numerator + denominator - 1n) / denominator;
}

function normalizeDepositProduct(product: DepositProductInput | DepositProduct): DepositProduct {
  return createDepositProduct(product);
}

function normalizeLoanProduct(product: LoanProductInput | LoanProduct): LoanProduct {
  return createLoanProduct(product);
}

export function createDepositProduct({
  id,
  bankId,
  currencyCode,
  minimumPrincipalMinorUnits,
  maximumPrincipalMinorUnits,
  annualRateBasisPoints,
  termDays,
  dayCountBasis = 365,
  compounding = 'simple',
  earlyWithdrawalAllowed = false,
  earlyWithdrawalPenaltyBasisPoints = 0,
  status = 'draft'
}: DepositProductInput): DepositProduct {
  const minimum = toMinorUnits(minimumPrincipalMinorUnits);
  const maximum = toMinorUnits(maximumPrincipalMinorUnits);
  if (minimum <= 0n || maximum < minimum) throw new RangeError('Deposit principal bounds are invalid.');
  if (!Number.isInteger(annualRateBasisPoints) || annualRateBasisPoints < 0 || annualRateBasisPoints > 100_000) {
    throw new RangeError('Annual deposit rate must be between 0 and 100000 basis points.');
  }
  integer(termDays, 'Deposit term days', 1, 3650);
  if (!ALLOWED_DAY_BASES.has(dayCountBasis)) throw new RangeError('Day-count basis must be 360, 365 or 366.');
  if (!['simple', 'daily'].includes(compounding)) throw new TypeError('Deposit compounding must be simple or daily.');
  if (typeof earlyWithdrawalAllowed !== 'boolean') throw new TypeError('earlyWithdrawalAllowed must be a boolean.');
  integer(earlyWithdrawalPenaltyBasisPoints, 'Early withdrawal penalty', 0, 10_000);
  if (!['draft', 'active', 'paused', 'retired'].includes(status)) throw new TypeError('Unsupported deposit product status.');
  return Object.freeze({
    id: requiredText(id, 'Deposit product ID'),
    bankId: requiredText(bankId, 'Bank ID'),
    currencyCode: normalizeCurrencyCode(currencyCode),
    minimumPrincipalMinorUnits: minimum,
    maximumPrincipalMinorUnits: maximum,
    annualRateBasisPoints,
    termDays,
    dayCountBasis,
    compounding,
    earlyWithdrawalAllowed,
    earlyWithdrawalPenaltyBasisPoints,
    status
  });
}

export function calculateDepositMaturity(
  product: DepositProductInput | DepositProduct,
  principalMinorUnits: MinorUnitInput,
  accrualDays: number = product?.termDays
): DepositMaturity {
  const definition = normalizeDepositProduct(product);
  if (definition.status !== 'active') throw new Error('Deposit product is not active.');
  const principal = toMinorUnits(principalMinorUnits);
  if (principal < definition.minimumPrincipalMinorUnits || principal > definition.maximumPrincipalMinorUnits) {
    throw new RangeError('Deposit principal is outside product limits.');
  }
  integer(accrualDays, 'Accrual days', 0, definition.termDays);
  let balance = principal;
  const denominator = RATE_DENOMINATOR * BigInt(definition.dayCountBasis);
  if (definition.compounding === 'simple') {
    const interest = roundHalfEven(principal * BigInt(definition.annualRateBasisPoints) * BigInt(accrualDays), denominator);
    balance += interest;
  } else {
    const dailyRate = BigInt(definition.annualRateBasisPoints);
    for (let day = 0; day < accrualDays; day++) {
      balance += roundHalfEven(balance * dailyRate, denominator);
    }
  }
  return Object.freeze({
    currencyCode: definition.currencyCode,
    principalMinorUnits: principal,
    interestMinorUnits: balance - principal,
    maturityMinorUnits: balance,
    accrualDays,
    compounding: definition.compounding
  });
}

export function createLoanProduct({
  id,
  bankId,
  currencyCode,
  minimumPrincipalMinorUnits,
  maximumPrincipalMinorUnits,
  annualRateBasisPoints,
  termMonths,
  repaymentMethod = 'annuity',
  originationFeeBasisPoints = 0,
  earlyRepaymentAllowed = false,
  lateFeeBasisPoints = 0,
  maximumLateFeeMinorUnits = 0n,
  status = 'draft'
}: LoanProductInput): LoanProduct {
  const minimum = toMinorUnits(minimumPrincipalMinorUnits);
  const maximum = toMinorUnits(maximumPrincipalMinorUnits);
  if (minimum <= 0n || maximum < minimum) throw new RangeError('Loan principal bounds are invalid.');
  integer(annualRateBasisPoints, 'Annual loan rate', 0, 100_000);
  integer(termMonths, 'Loan term months', 1, 360);
  if (!['annuity', 'equal_principal'].includes(repaymentMethod)) throw new TypeError('Unsupported loan repayment method.');
  integer(originationFeeBasisPoints, 'Origination fee', 0, 9_999);
  if (typeof earlyRepaymentAllowed !== 'boolean') throw new TypeError('earlyRepaymentAllowed must be a boolean.');
  integer(lateFeeBasisPoints, 'Late fee', 0, 10_000);
  const maximumLateFee = nonNegative(maximumLateFeeMinorUnits, 'Maximum late fee');
  if (!['draft', 'active', 'paused', 'retired'].includes(status)) throw new TypeError('Unsupported loan product status.');
  return Object.freeze({
    id: requiredText(id, 'Loan product ID'),
    bankId: requiredText(bankId, 'Bank ID'),
    currencyCode: normalizeCurrencyCode(currencyCode),
    minimumPrincipalMinorUnits: minimum,
    maximumPrincipalMinorUnits: maximum,
    annualRateBasisPoints,
    termMonths,
    repaymentMethod,
    originationFeeBasisPoints,
    earlyRepaymentAllowed,
    lateFeeBasisPoints,
    maximumLateFeeMinorUnits: maximumLateFee,
    status
  });
}

function addUtcMonths(value: TimestampInput, months: number): string {
  const date = new Date(timestamp(value, 'First due date'));
  const targetMonth = date.getUTCMonth() + months;
  const targetYear = date.getUTCFullYear() + Math.floor(targetMonth / 12);
  const normalizedMonth = ((targetMonth % 12) + 12) % 12;
  const day = date.getUTCDate();
  const lastDay = new Date(Date.UTC(targetYear, normalizedMonth + 1, 0)).getUTCDate();
  return new Date(Date.UTC(
    targetYear,
    normalizedMonth,
    Math.min(day, lastDay),
    date.getUTCHours(),
    date.getUTCMinutes(),
    date.getUTCSeconds(),
    date.getUTCMilliseconds()
  )).toISOString();
}

export function calculateLoanSchedule(
  product: LoanProductInput | LoanProduct,
  principalMinorUnits: MinorUnitInput,
  firstDueAt: TimestampInput
): LoanSchedule {
  const definition = normalizeLoanProduct(product);
  if (definition.status !== 'active') throw new Error('Loan product is not active.');
  const principal = toMinorUnits(principalMinorUnits);
  if (principal < definition.minimumPrincipalMinorUnits || principal > definition.maximumPrincipalMinorUnits) {
    throw new RangeError('Loan principal is outside product limits.');
  }
  const firstDue = new Date(timestamp(firstDueAt, 'First due date')).toISOString();
  const periods = BigInt(definition.termMonths);
  const monthlyRate = BigInt(definition.annualRateBasisPoints);
  const monthlyDenominator = RATE_DENOMINATOR * MONTHLY_DAY_COUNT;
  let scheduledPayment: bigint;
  if (monthlyRate === 0n) {
    scheduledPayment = ceilDiv(principal, periods);
  } else {
    const growth = (monthlyDenominator + monthlyRate) ** periods;
    const base = monthlyDenominator ** periods;
    scheduledPayment = roundHalfEven(principal * monthlyRate * growth, monthlyDenominator * (growth - base));
    if (scheduledPayment <= 0n) scheduledPayment = 1n;
  }
  const equalPrincipal = ceilDiv(principal, periods);
  let balance = principal;
  let totalInterest = 0n;
  const installments: LoanInstallment[] = [];
  for (let index = 0; index < definition.termMonths; index++) {
    if (balance === 0n) break;
    const interest = roundHalfEven(balance * monthlyRate, monthlyDenominator);
    let principalPart = definition.repaymentMethod === 'equal_principal'
      ? equalPrincipal
      : scheduledPayment - interest;
    if (index === definition.termMonths - 1) principalPart = balance;
    if (principalPart <= 0n) throw new RangeError('Scheduled payment does not amortize the loan principal.');
    if (principalPart > balance) principalPart = balance;
    const total = principalPart + interest;
    balance -= principalPart;
    totalInterest += interest;
    installments.push(Object.freeze({
      sequence: index + 1,
      dueAt: addUtcMonths(firstDue, index),
      principalMinorUnits: principalPart,
      interestMinorUnits: interest,
      totalMinorUnits: total,
      remainingPrincipalMinorUnits: balance
    }));
  }
  const originationFeeMinorUnits = roundHalfEven(principal * BigInt(definition.originationFeeBasisPoints), RATE_DENOMINATOR);
  if (originationFeeMinorUnits >= principal) throw new RangeError('Origination fee must be less than the loan principal.');
  return Object.freeze({
    currencyCode: definition.currencyCode,
    principalMinorUnits: principal,
    repaymentMethod: definition.repaymentMethod,
    actualTermMonths: installments.length,
    scheduledPaymentMinorUnits: definition.repaymentMethod === 'annuity' ? scheduledPayment : null,
    scheduledPrincipalMinorUnits: definition.repaymentMethod === 'equal_principal' ? equalPrincipal : null,
    originationFeeMinorUnits,
    netDisbursementMinorUnits: principal - originationFeeMinorUnits,
    totalInterestMinorUnits: totalInterest,
    totalRepaymentMinorUnits: principal + totalInterest,
    totalBorrowingCostMinorUnits: totalInterest + originationFeeMinorUnits,
    installments: Object.freeze(installments)
  });
}

export function allocateLoanRepayment({
  paymentMinorUnits,
  feesDueMinorUnits = 0n,
  penaltiesDueMinorUnits = 0n,
  interestDueMinorUnits = 0n,
  principalOutstandingMinorUnits
}: LoanRepaymentInput): LoanRepaymentAllocation {
  let remaining = toMinorUnits(paymentMinorUnits);
  if (remaining <= 0n) throw new RangeError('Loan repayment must be positive.');
  const buckets: Record<RepaymentBucket, bigint> = {
    fees: nonNegative(feesDueMinorUnits, 'Fees due'),
    penalties: nonNegative(penaltiesDueMinorUnits, 'Penalties due'),
    interest: nonNegative(interestDueMinorUnits, 'Interest due'),
    principal: nonNegative(principalOutstandingMinorUnits, 'Principal outstanding')
  };
  const applied: Record<RepaymentBucket, bigint> = {
    fees: 0n,
    penalties: 0n,
    interest: 0n,
    principal: 0n
  };
  const priority: readonly RepaymentBucket[] = ['fees', 'penalties', 'interest', 'principal'];
  for (const key of priority) {
    const amount = remaining < buckets[key] ? remaining : buckets[key];
    applied[key] = amount;
    remaining -= amount;
  }
  return Object.freeze({
    appliedToFeesMinorUnits: applied.fees,
    appliedToPenaltiesMinorUnits: applied.penalties,
    appliedToInterestMinorUnits: applied.interest,
    appliedToPrincipalMinorUnits: applied.principal,
    unappliedMinorUnits: remaining,
    totalAppliedMinorUnits: toMinorUnits(paymentMinorUnits) - remaining
  });
}
