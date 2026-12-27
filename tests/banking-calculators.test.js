import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createDepositProduct, calculateDepositMaturity,
  createLoanProduct, calculateLoanSchedule, allocateLoanRepayment
} from '../src/domain/banking.js';

const deposit = overrides => createDepositProduct({
  id:'deposit-1', bankId:'bank-1', currencyCode:'LUNA',
  minimumPrincipalMinorUnits:1000n, maximumPrincipalMinorUnits:100000000n,
  annualRateBasisPoints:1000, termDays:365, dayCountBasis:365,
  compounding:'simple', earlyWithdrawalAllowed:false,
  earlyWithdrawalPenaltyBasisPoints:0, status:'active', ...overrides
});

const loan = overrides => createLoanProduct({
  id:'loan-1', bankId:'bank-1', currencyCode:'LUNA',
  minimumPrincipalMinorUnits:1000n, maximumPrincipalMinorUnits:100000000n,
  annualRateBasisPoints:1200, termMonths:12, repaymentMethod:'annuity',
  originationFeeBasisPoints:100, earlyRepaymentAllowed:false,
  lateFeeBasisPoints:50, maximumLateFeeMinorUnits:5000n,
  status:'active', ...overrides
});

test('simple deposit maturity uses exact integer minor units and half-even rounding', () => {
  const result = calculateDepositMaturity(deposit(), 100000n);
  assert.equal(result.principalMinorUnits, 100000n);
  assert.equal(result.interestMinorUnits, 10000n);
  assert.equal(result.maturityMinorUnits, 110000n);
});

test('daily deposit compounding is deterministic and term bounds are enforced', () => {
  const product = deposit({ compounding:'daily', annualRateBasisPoints:1200, termDays:30 });
  const result = calculateDepositMaturity(product, 100000n, 30);
  assert.ok(result.interestMinorUnits > 0n);
  assert.equal(result.accrualDays, 30);
  assert.throws(() => calculateDepositMaturity(product, 999n, 30), /outside product limits/);
  assert.throws(() => calculateDepositMaturity(product, 1000n, 31), /between 0 and 30/);
});

test('loan products preserve server-backed early payoff permission while scheduled amortization remains deterministic', () => {
  const product = loan({ earlyRepaymentAllowed:true });
  assert.equal(product.earlyRepaymentAllowed,true);
  const schedule = calculateLoanSchedule(product,120000n,'2027-01-15T00:00:00.000Z');
  assert.equal(schedule.installments.length,12);
  assert.equal(schedule.installments.at(-1).remainingPrincipalMinorUnits,0n);
});

test('annuity loan schedule amortizes principal and reconciles every installment', () => {
  const result = calculateLoanSchedule(loan(), 120000n, '2027-01-15T00:00:00.000Z');
  assert.equal(result.actualTermMonths, 12);
  assert.equal(result.installments.length, 12);
  assert.equal(result.installments.reduce((sum, item) => sum + item.principalMinorUnits, 0n), 120000n);
  assert.equal(result.installments.reduce((sum, item) => sum + item.totalMinorUnits, 0n), result.totalRepaymentMinorUnits);
  assert.ok(result.totalInterestMinorUnits > 0n);
  assert.equal(result.originationFeeMinorUnits, 1200n);
  assert.equal(result.netDisbursementMinorUnits, 118800n);
  assert.equal(result.totalBorrowingCostMinorUnits, result.totalInterestMinorUnits + 1200n);
  assert.equal(result.installments.at(-1).remainingPrincipalMinorUnits, 0n);
  assert.throws(() => calculateLoanSchedule(loan({ originationFeeBasisPoints:10_000 }),120000n,'2027-01-15'), /between 0 and 9999/);
});

test('zero-rate equal-principal loan has no interest and clears exact principal', () => {
  const result = calculateLoanSchedule(loan({
    annualRateBasisPoints:0, repaymentMethod:'equal_principal',
    originationFeeBasisPoints:0
  }), 120000n, '2027-01-31T00:00:00.000Z');
  assert.equal(result.totalInterestMinorUnits, 0n);
  assert.equal(result.totalRepaymentMinorUnits, 120000n);
  assert.equal(result.installments.at(-1).remainingPrincipalMinorUnits, 0n);
  assert.equal(result.installments[1].dueAt, '2027-02-28T00:00:00.000Z');
});

test('repayments allocate fees, penalties, interest, then principal without over-crediting', () => {
  const result = allocateLoanRepayment({
    paymentMinorUnits:1000n, feesDueMinorUnits:100n, penaltiesDueMinorUnits:50n,
    interestDueMinorUnits:200n, principalOutstandingMinorUnits:900n
  });
  assert.equal(result.appliedToFeesMinorUnits, 100n);
  assert.equal(result.appliedToPenaltiesMinorUnits, 50n);
  assert.equal(result.appliedToInterestMinorUnits, 200n);
  assert.equal(result.appliedToPrincipalMinorUnits, 650n);
  assert.equal(result.unappliedMinorUnits, 0n);
  assert.equal(result.totalAppliedMinorUnits, 1000n);
});

test('repayment preserves excess funds as unapplied and rejects invalid payments', () => {
  const result = allocateLoanRepayment({ paymentMinorUnits:1000n, principalOutstandingMinorUnits:400n });
  assert.equal(result.appliedToPrincipalMinorUnits, 400n);
  assert.equal(result.unappliedMinorUnits, 600n);
  assert.throws(() => allocateLoanRepayment({ paymentMinorUnits:0n, principalOutstandingMinorUnits:400n }), /positive/);
});

test('loan product rejects non-boolean early repayment permissions and unsupported statuses', () => {
  assert.throws(() => loan({ earlyRepaymentAllowed: 'yes' }), /must be a boolean/i);
  assert.throws(() => loan({ status: 'enabled' }), /unsupported loan product status/i);
  assert.throws(() => deposit({ status: 'enabled' }), /unsupported deposit product status/i);
});
