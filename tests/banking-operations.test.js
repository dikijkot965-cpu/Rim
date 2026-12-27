import test from 'node:test';
import assert from 'node:assert/strict';
import {
  assessLoanApplication, buildPaymentCalendar, calculateReserveRequirement,
  calculateRefinancingCapacity, calculateTreasuryBondCashflows,
  calculateExchangeFee, distributeDividend, netInterbankTransfers,
  calculateBankRiskMetrics, calculateDepositSettlement, calculateLoanLateFee
} from '../src/domain/banking-operations.js';

test('credit affordability uses exact integer ratios and leaves final approval to underwriting', () => {
  const result = assessLoanApplication({
    monthlyIncomeMinorUnits: 200000n, monthlyLivingCostsMinorUnits: 90000n,
    existingDebtPaymentsMinorUnits: 20000n, proposedPaymentMinorUnits: 50000n,
    maximumDebtServiceRatioBasisPoints: 4000, minimumMonthlySurplusMinorUnits: 30000n
  });
  assert.equal(result.debtServiceRatioBasisPoints, 3500);
  assert.equal(result.disposableAfterNewLoanMinorUnits, 40000n);
  assert.equal(result.approvedByThisCheck, true);
  assert.equal(result.decision, 'within_policy');
});

test('credit affordability flags excessive debt service and insufficient surplus', () => {
  const result = assessLoanApplication({
    monthlyIncomeMinorUnits: 100000n, monthlyLivingCostsMinorUnits: 70000n,
    existingDebtPaymentsMinorUnits: 20000n, proposedPaymentMinorUnits: 30000n
  });
  assert.equal(result.approvedByThisCheck, false);
  assert.deepEqual(result.reasons, ['debt_service_ratio_exceeded','insufficient_monthly_surplus']);
  assert.throws(() => assessLoanApplication({ monthlyIncomeMinorUnits: 0n, proposedPaymentMinorUnits: 1n }), /positive/);
});

test('payment calendar marks paid, overdue, due-today and upcoming installments', () => {
  const rows = buildPaymentCalendar({
    contractId: 'loan-1', paidThroughSequence: 1, asOf: '2026-12-09T12:00:00Z',
    installments: [
      { sequence: 1, dueAt: '2026-12-01T00:00:00Z', totalMinorUnits: 100n },
      { sequence: 2, dueAt: '2026-12-08T00:00:00Z', totalMinorUnits: 100n },
      { sequence: 3, dueAt: '2026-12-09T23:00:00Z', totalMinorUnits: 100n },
      { sequence: 4, dueAt: '2026-12-10T00:00:00Z', totalMinorUnits: 100n }
    ]
  });
  assert.deepEqual(rows.map(row => row.status), ['paid','overdue','due_today','upcoming']);
});

test('central bank reserve requirement rounds up to the next minor unit', () => {
  const result = calculateReserveRequirement({
    depositLiabilitiesMinorUnits: 10001n, reserveRatioBasisPoints: 750, reserveBalanceMinorUnits: 751n
  });
  assert.equal(result.requiredReserveMinorUnits, 751n);
  assert.equal(result.compliant, true);
  assert.equal(result.surplusOrShortfallMinorUnits, 0n);
});

test('refinancing capacity applies collateral haircut and facility cap', () => {
  const result = calculateRefinancingCapacity({
    eligibleCollateralMinorUnits: 100000n, collateralHaircutBasisPoints: 2000,
    facilityLimitMinorUnits: 70000n, requestedMinorUnits: 80000n
  });
  assert.equal(result.haircutAdjustedCollateralMinorUnits, 80000n);
  assert.equal(result.availableCapacityMinorUnits, 70000n);
  assert.equal(result.approvedMinorUnits, 70000n);
  assert.equal(result.shortfallMinorUnits, 10000n);
});

test('treasury bond cashflows include coupons and principal redemption on maturity', () => {
  const result = calculateTreasuryBondCashflows({
    faceMinorUnits: 100000n, annualCouponRateBasisPoints: 800,
    couponPaymentsPerYear: 2, periodsRemaining: 2, firstPaymentAt: '2027-06-30T00:00:00Z'
  });
  assert.equal(result.totalCouponMinorUnits, '8000');
  assert.equal(result.totalRedemptionMinorUnits, '108000');
  assert.equal(result.cashflows[0].dueAt, '2027-06-30T00:00:00.000Z');
  assert.equal(result.cashflows[1].principalMinorUnits, '100000');
});

test('exchange fees use half-even rounding and configured fee bounds', () => {
  assert.equal(calculateExchangeFee({ notionalMinorUnits: 250n, feeBasisPoints: 200 }).feeMinorUnits, 5n);
  assert.equal(calculateExchangeFee({
    notionalMinorUnits: 100n, feeBasisPoints: 1, minimumFeeMinorUnits: 3n, maximumFeeMinorUnits: 4n
  }).feeMinorUnits, 3n);
});

test('dividends allocate every minor unit deterministically and retain unpaid profit', () => {
  const result = distributeDividend({
    distributableProfitMinorUnits: 100n, payoutRatioBasisPoints: 5000,
    shareholders: [{ ownerId: 'b', shares: 1n }, { ownerId: 'a', shares: 1n }, { ownerId: 'c', shares: 1n }]
  });
  assert.equal(result.totalDividendMinorUnits, '50');
  assert.equal(result.retainedProfitMinorUnits, '50');
  assert.deepEqual(result.allocations, [
    { ownerId: 'a', dividendMinorUnits: '17' },
    { ownerId: 'b', dividendMinorUnits: '17' },
    { ownerId: 'c', dividendMinorUnits: '16' }
  ]);
});

test('interbank netting produces zero-sum settlement positions per currency', () => {
  const rows = netInterbankTransfers([
    { id: 't1', fromBankId: 'A', toBankId: 'B', currencyCode: 'LUNA', amountMinorUnits: 100n },
    { id: 't2', fromBankId: 'B', toBankId: 'C', currencyCode: 'LUNA', amountMinorUnits: 40n },
    { id: 't3', fromBankId: 'C', toBankId: 'A', currencyCode: 'LUNA', amountMinorUnits: 10n }
  ]);
  assert.deepEqual(rows.map(row => [row.bankId,row.netMinorUnits]), [['A','-90'],['B','60'],['C','30']]);
  assert.throws(() => netInterbankTransfers([
    { id: 'same', fromBankId: 'A', toBankId: 'B', currencyCode: 'LUNA', amountMinorUnits: 1n },
    { id: 'same', fromBankId: 'B', toBankId: 'A', currencyCode: 'LUNA', amountMinorUnits: 1n }
  ]), /invalid/);
});

test('bank risk dashboard reports liquidity, capital, NPL and depositor concentration', () => {
  const result = calculateBankRiskMetrics({
    liquidAssetsMinorUnits: 900n, stressedNetOutflows30dMinorUnits: 1000n,
    regulatoryCapitalMinorUnits: 700n, riskWeightedAssetsMinorUnits: 10000n,
    nonPerformingLoansMinorUnits: 600n, grossLoansMinorUnits: 10000n,
    largestDepositorMinorUnits: 2500n, totalDepositsMinorUnits: 10000n
  });
  assert.equal(result.liquidityCoverageRatioBasisPoints, 9000);
  assert.equal(result.capitalAdequacyRatioBasisPoints, 700);
  assert.equal(result.nonPerformingLoanRatioBasisPoints, 600);
  assert.equal(result.largestDepositorConcentrationBasisPoints, 2500);
  assert.deepEqual(result.warnings, [
    'liquidity_coverage_below_100_percent','capital_adequacy_below_8_percent',
    'non_performing_loans_above_5_percent','largest_depositor_above_20_percent'
  ]);
});

test('deposit settlement applies accrued interest and early-withdrawal penalty exactly', () => {
  const product = {
    id: 'deposit-1', bankId: 'bank-1', currencyCode: 'LUNA',
    minimumPrincipalMinorUnits: 1n, maximumPrincipalMinorUnits: 100000n,
    annualRateBasisPoints: 1000, termDays: 30, dayCountBasis: 365,
    compounding: 'simple', earlyWithdrawalAllowed: true,
    earlyWithdrawalPenaltyBasisPoints: 5000, status: 'active'
  };
  const result = calculateDepositSettlement({
    product, principalMinorUnits: 10000n,
    openedAt: '2026-01-01T10:00:00Z', closedAt: '2026-01-11T10:00:00Z'
  });
  assert.equal(result.elapsedDays, 10);
  assert.equal(result.accruedInterestMinorUnits, '27');
  assert.equal(result.earlyWithdrawalPenaltyMinorUnits, '14');
  assert.equal(result.payoutMinorUnits, '10013');
  assert.equal(result.earlyWithdrawal, true);
});

test('deposit settlement rejects prohibited early closure and dates beyond maturity', () => {
  const product = {
    id: 'deposit-2', bankId: 'bank-1', currencyCode: 'LUNA',
    minimumPrincipalMinorUnits: 1n, maximumPrincipalMinorUnits: 100000n,
    annualRateBasisPoints: 100, termDays: 30, dayCountBasis: 365,
    compounding: 'simple', earlyWithdrawalAllowed: false,
    earlyWithdrawalPenaltyBasisPoints: 0, status: 'active'
  };
  const input = { product, principalMinorUnits: 10000n, openedAt: '2026-01-01', closedAt: '2026-01-10' };
  assert.throws(() => calculateDepositSettlement(input), /not permitted/);
  assert.throws(() => calculateDepositSettlement({ ...input, closedAt: '2026-02-02' }), /exceeds/);
});

test('deposit settlement counts complete elapsed 24-hour periods, not calendar boundaries', () => {
  const product = {
    id: 'deposit-exact-day', bankId: 'bank-1', currencyCode: 'LUNA',
    minimumPrincipalMinorUnits: 1n, maximumPrincipalMinorUnits: 100000n,
    annualRateBasisPoints: 10000, termDays: 1, dayCountBasis: 365,
    compounding: 'simple', earlyWithdrawalAllowed: true,
    earlyWithdrawalPenaltyBasisPoints: 0, status: 'active'
  };
  const input = {
    product, principalMinorUnits: 36500n,
    openedAt: '2026-01-01T23:59:59.000Z'
  };
  const oneSecondLater = calculateDepositSettlement({
    ...input, closedAt: '2026-01-02T00:00:00.000Z'
  });
  assert.equal(oneSecondLater.elapsedDays, 0);
  assert.equal(oneSecondLater.accruedInterestMinorUnits, '0');
  assert.equal(oneSecondLater.earlyWithdrawal, true);

  const exactlyOneDay = calculateDepositSettlement({
    ...input, closedAt: '2026-01-02T23:59:59.000Z'
  });
  assert.equal(exactlyOneDay.elapsedDays, 1);
  assert.equal(exactlyOneDay.accruedInterestMinorUnits, '100');
  assert.equal(exactlyOneDay.earlyWithdrawal, false);

  assert.throws(() => calculateDepositSettlement({
    ...input, closedAt: '2026-01-02T23:59:59.001Z'
  }), /exceeds the contract term/);
});

test('loan late fee is capped by the product maximum', () => {
  assert.equal(calculateLoanLateFee({
    overdueBaseMinorUnits: 5000n, lateFeeBasisPoints: 500,
    maximumLateFeeMinorUnits: 200n
  }), 200n);
});

test('deposit settlement applies the product default zero penalty when optional penalty is omitted', () => {
  const product = {
    id: 'deposit-default-penalty', bankId: 'bank-1', currencyCode: 'LUNA',
    minimumPrincipalMinorUnits: 1n, maximumPrincipalMinorUnits: 100000n,
    annualRateBasisPoints: 1000, termDays: 30, dayCountBasis: 365,
    compounding: 'simple', earlyWithdrawalAllowed: true, status: 'active'
  };
  const result = calculateDepositSettlement({
    product,
    principalMinorUnits: 10000n,
    openedAt: '2026-01-01T10:00:00Z',
    closedAt: '2026-01-02T10:00:00Z'
  });
  assert.equal(result.earlyWithdrawal, true);
  assert.equal(result.earlyWithdrawalPenaltyMinorUnits, '0');
  assert.equal(result.payoutMinorUnits, '10003');
});
