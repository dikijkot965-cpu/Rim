import { calculateDepositMaturity, createDepositProduct } from './banking.js';
import { normalizeCurrencyCode, toMinorUnits } from './money.js';

const BPS = 10_000n;
const asMinor = (value, label, { positive = false } = {}) => {
  const amount = toMinorUnits(value);
  if (positive ? amount <= 0n : amount < 0n) throw new RangeError(`${label} must be ${positive ? 'positive' : 'non-negative'}.`);
  return amount;
};
const boundedInteger = (value, label, min, max) => {
  if (!Number.isSafeInteger(value) || value < min || value > max) throw new RangeError(`${label} must be an integer from ${min} to ${max}.`);
  return value;
};
const roundHalfEven = (n, d) => {
  if (d <= 0n) throw new RangeError('Denominator must be positive.');
  const sign = n < 0n ? -1n : 1n;
  const a = n < 0n ? -n : n;
  let q = a / d;
  const r = a % d;
  if (r * 2n > d || (r * 2n === d && q % 2n === 1n)) q++;
  return q * sign;
};
const floorDiv = (n, d) => n / d;
const ratioBps = (numerator, denominator) => denominator === 0n ? null : Number((numerator * BPS) / denominator);

function assessLoanApplication({
  monthlyIncomeMinorUnits, monthlyLivingCostsMinorUnits = 0n,
  existingDebtPaymentsMinorUnits = 0n, proposedPaymentMinorUnits,
  maximumDebtServiceRatioBasisPoints = 4_500,
  minimumMonthlySurplusMinorUnits = 0n
}) {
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
  const reasons = [];
  if (ratio > maximumDebtServiceRatioBasisPoints) reasons.push('debt_service_ratio_exceeded');
  if (disposableAfterNewLoan < surplusFloor) reasons.push('insufficient_monthly_surplus');
  return Object.freeze({
    decision: reasons.length ? 'manual_review_or_decline' : 'within_policy',
    approvedByThisCheck: reasons.length === 0,
    monthlyIncomeMinorUnits: income,
    monthlyDebtPaymentsMinorUnits: totalDebt,
    debtServiceRatioBasisPoints: ratio,
    disposableAfterNewLoanMinorUnits: disposableAfterNewLoan,
    reasons: Object.freeze(reasons)
  });
}

function buildPaymentCalendar({ contractId, installments, paidThroughSequence = 0, asOf = new Date().toISOString() }) {
  const id = String(contractId ?? '').trim();
  if (!id) throw new TypeError('Contract ID is required.');
  if (!Array.isArray(installments)) throw new TypeError('Installments must be an array.');
  boundedInteger(paidThroughSequence, 'Paid-through sequence', 0, installments.length);
  const now = new Date(asOf);
  if (!Number.isFinite(now.getTime())) throw new TypeError('Calendar reference date is invalid.');
  const today = now.toISOString().slice(0, 10);
  return Object.freeze(installments.map((item, index) => {
    const sequence = Number(item.sequence ?? index + 1);
    boundedInteger(sequence, 'Installment sequence', 1, 10_000);
    const due = new Date(item.dueAt);
    if (!Number.isFinite(due.getTime())) throw new TypeError('Installment due date is invalid.');
    const dueDate = due.toISOString().slice(0, 10);
    const status = sequence <= paidThroughSequence ? 'paid'
      : dueDate < today ? 'overdue'
      : dueDate === today ? 'due_today' : 'upcoming';
    return Object.freeze({
      contractId: id, sequence, dueAt: due.toISOString(), status,
      amountMinorUnits: asMinor(item.totalMinorUnits, 'Installment amount', { positive: true }).toString()
    });
  }));
}

function calculateReserveRequirement({ depositLiabilitiesMinorUnits, reserveRatioBasisPoints, reserveBalanceMinorUnits }) {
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

function calculateRefinancingCapacity({
  eligibleCollateralMinorUnits, collateralHaircutBasisPoints,
  facilityLimitMinorUnits, requestedMinorUnits
}) {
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

function addUtcMonths(value, months) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) throw new TypeError('First coupon date is invalid.');
  const month = date.getUTCMonth() + months;
  const year = date.getUTCFullYear() + Math.floor(month / 12);
  const normalizedMonth = ((month % 12) + 12) % 12;
  const day = Math.min(date.getUTCDate(), new Date(Date.UTC(year, normalizedMonth + 1, 0)).getUTCDate());
  return new Date(Date.UTC(year, normalizedMonth, day, date.getUTCHours(), date.getUTCMinutes(), date.getUTCSeconds())).toISOString();
}

function calculateTreasuryBondCashflows({
  faceMinorUnits, annualCouponRateBasisPoints, couponPaymentsPerYear = 2,
  periodsRemaining, firstPaymentAt
}) {
  const face = asMinor(faceMinorUnits, 'Bond face value', { positive: true });
  boundedInteger(annualCouponRateBasisPoints, 'Annual coupon rate', 0, 100_000);
  boundedInteger(couponPaymentsPerYear, 'Coupon frequency', 1, 12);
  if (12 % couponPaymentsPerYear !== 0) throw new RangeError('Coupon frequency must divide 12 months.');
  boundedInteger(periodsRemaining, 'Remaining coupon periods', 1, 1200);
  const periodMonths = 12 / couponPaymentsPerYear;
  const coupon = roundHalfEven(face * BigInt(annualCouponRateBasisPoints), BPS * BigInt(couponPaymentsPerYear));
  const cashflows = Array.from({ length: periodsRemaining }, (_, index) => Object.freeze({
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

function calculateExchangeFee({ notionalMinorUnits, feeBasisPoints, minimumFeeMinorUnits = 0n, maximumFeeMinorUnits = null }) {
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

function distributeDividend({ distributableProfitMinorUnits, payoutRatioBasisPoints, shareholders }) {
  const profit = asMinor(distributableProfitMinorUnits, 'Distributable profit');
  boundedInteger(payoutRatioBasisPoints, 'Dividend payout ratio', 0, 10_000);
  if (!Array.isArray(shareholders) || shareholders.length === 0) throw new TypeError('Shareholders are required.');
  const seen = new Set();
  const normalized = shareholders.map(holder => {
    const id = String(holder.ownerId ?? '').trim();
    if (!id || seen.has(id)) throw new TypeError('Shareholder IDs must be unique and non-empty.');
    seen.add(id);
    return { ownerId: id, shares: asMinor(holder.shares, 'Share count', { positive: true }) };
  });
  const totalShares = normalized.reduce((sum, holder) => sum + holder.shares, 0n);
  const pool = roundHalfEven(profit * BigInt(payoutRatioBasisPoints), BPS);
  const rows = normalized.map(holder => {
    const numerator = pool * holder.shares;
    return { ownerId: holder.ownerId, dividendMinorUnits: numerator / totalShares, remainder: numerator % totalShares };
  });
  let remainder = pool - rows.reduce((sum, row) => sum + row.dividendMinorUnits, 0n);
  rows.sort((a, b) => a.remainder === b.remainder ? a.ownerId.localeCompare(b.ownerId) : a.remainder > b.remainder ? -1 : 1);
  for (let i = 0; remainder > 0n; i++, remainder--) rows[i].dividendMinorUnits++;
  const allocations = rows.map(({ ownerId, dividendMinorUnits }) => Object.freeze({ ownerId, dividendMinorUnits: dividendMinorUnits.toString() }));
  return Object.freeze({
    totalDividendMinorUnits: pool.toString(),
    retainedProfitMinorUnits: (profit - pool).toString(),
    allocations: Object.freeze(allocations)
  });
}

function netInterbankTransfers(transfers) {
  if (!Array.isArray(transfers)) throw new TypeError('Transfers must be an array.');
  const seen = new Set();
  const positions = new Map();
  for (const transfer of transfers) {
    const id = String(transfer.id ?? '').trim();
    const from = String(transfer.fromBankId ?? '').trim();
    const to = String(transfer.toBankId ?? '').trim();
    const currency = normalizeCurrencyCode(transfer.currencyCode);
    const amount = asMinor(transfer.amountMinorUnits, 'Interbank amount', { positive: true });
    if (!id || seen.has(id) || !from || !to || from === to) throw new TypeError('Interbank transfer identity or parties are invalid.');
    seen.add(id);
    for (const [bank, delta] of [[from, -amount], [to, amount]]) {
      const key = bank + ':' + currency;
      positions.set(key, (positions.get(key) || 0n) + delta);
    }
  }
  const result = [...positions.entries()].map(([key, netMinorUnits]) => {
    const split = key.lastIndexOf(':');
    return Object.freeze({ bankId: key.slice(0, split), currencyCode: key.slice(split + 1), netMinorUnits: netMinorUnits.toString() });
  }).sort((a, b) => a.currencyCode.localeCompare(b.currencyCode) || a.bankId.localeCompare(b.bankId));
  const sums = new Map();
  for (const row of result) sums.set(row.currencyCode, (sums.get(row.currencyCode) || 0n) + BigInt(row.netMinorUnits));
  if ([...sums.values()].some(value => value !== 0n)) throw new Error('Interbank net positions are not balanced.');
  return Object.freeze(result);
}

function calculateBankRiskMetrics({
  liquidAssetsMinorUnits, stressedNetOutflows30dMinorUnits,
  regulatoryCapitalMinorUnits, riskWeightedAssetsMinorUnits,
  nonPerformingLoansMinorUnits, grossLoansMinorUnits,
  largestDepositorMinorUnits, totalDepositsMinorUnits
}) {
  const liquid = asMinor(liquidAssetsMinorUnits, 'Liquid assets');
  const outflows = asMinor(stressedNetOutflows30dMinorUnits, 'Stressed outflows');
  const capital = asMinor(regulatoryCapitalMinorUnits, 'Regulatory capital');
  const rwa = asMinor(riskWeightedAssetsMinorUnits, 'Risk-weighted assets');
  const npl = asMinor(nonPerformingLoansMinorUnits, 'Non-performing loans');
  const loans = asMinor(grossLoansMinorUnits, 'Gross loans');
  const largest = asMinor(largestDepositorMinorUnits, 'Largest depositor');
  const deposits = asMinor(totalDepositsMinorUnits, 'Total deposits');
  if (npl > loans || largest > deposits) throw new RangeError('Risk metric numerator exceeds its denominator.');
  return Object.freeze({
    liquidityCoverageRatioBasisPoints: ratioBps(liquid, outflows),
    capitalAdequacyRatioBasisPoints: ratioBps(capital, rwa),
    nonPerformingLoanRatioBasisPoints: ratioBps(npl, loans),
    largestDepositorConcentrationBasisPoints: ratioBps(largest, deposits),
    liquiditySurplusMinorUnits: (liquid - outflows).toString(),
    warnings: Object.freeze([
      ...(outflows > 0n && liquid * BPS < outflows * 10_000n ? ['liquidity_coverage_below_100_percent'] : []),
      ...(rwa > 0n && capital * 10_000n < rwa * 800n ? ['capital_adequacy_below_8_percent'] : []),
      ...(loans > 0n && npl * 10_000n > loans * 500n ? ['non_performing_loans_above_5_percent'] : []),
      ...(deposits > 0n && largest * 10_000n > deposits * 2_000n ? ['largest_depositor_above_20_percent'] : [])
    ])
  });
}

function calculateDepositSettlement({ product, principalMinorUnits, openedAt, closedAt }) {
  const opened = new Date(openedAt);
  const closed = new Date(closedAt);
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
  // Accrue only complete 24-hour periods. Calendar-date changes are not
  // maturity events: a deposit opened one second before midnight must not
  // earn a full day (or become mature) one second later.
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

function calculateLoanLateFee({ overdueBaseMinorUnits, lateFeeBasisPoints, maximumLateFeeMinorUnits }) {
  const base = asMinor(overdueBaseMinorUnits, 'Overdue base');
  const maximum = asMinor(maximumLateFeeMinorUnits, 'Maximum late fee');
  boundedInteger(lateFeeBasisPoints, 'Late fee rate', 0, 10_000);
  const calculated = roundHalfEven(base * BigInt(lateFeeBasisPoints), BPS);
  return calculated > maximum ? maximum : calculated;
}

export {
  assessLoanApplication,
  buildPaymentCalendar,
  calculateBankRiskMetrics,
  calculateDepositSettlement,
  calculateExchangeFee,
  calculateLoanLateFee,
  calculateRefinancingCapacity,
  calculateReserveRequirement,
  calculateTreasuryBondCashflows,
  distributeDividend,
  netInterbankTransfers
};
