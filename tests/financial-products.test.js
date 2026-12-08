import test from 'node:test';
import assert from 'node:assert/strict';
import { createDepositProduct, calculateDepositMaturity, createLoanProduct, calculateLoanSchedule, allocateLoanRepayment } from '../src/domain/banking.js';

const deposit = (overrides = {}) => createDepositProduct({
  id:'dep-1',bankId:'bank-1',currencyCode:'LUNA',minimumPrincipalMinorUnits:1000n,
  maximumPrincipalMinorUnits:1_000_000_000n,annualRateBasisPoints:1200,termDays:365,
  compounding:'simple',status:'active',...overrides
});
const loan = (overrides = {}) => createLoanProduct({
  id:'loan-1',bankId:'bank-1',currencyCode:'LUNA',minimumPrincipalMinorUnits:1000n,
  maximumPrincipalMinorUnits:1_000_000_000n,annualRateBasisPoints:1200,termMonths:12,
  repaymentMethod:'annuity',status:'active',...overrides
});

test('simple deposit accrual uses exact minor-unit arithmetic',()=>{
 const result=calculateDepositMaturity(deposit(),100_000n);
 assert.equal(result.interestMinorUnits,12_000n);
 assert.equal(result.maturityMinorUnits,112_000n);
 assert.equal(result.accrualDays,365);
});
test('daily compounding is deterministic and not below simple accrual for positive rates',()=>{
 const simple=calculateDepositMaturity(deposit({compounding:'simple'}),100_000n);
 const daily=calculateDepositMaturity(deposit({compounding:'daily'}),100_000n);
 assert.ok(daily.interestMinorUnits>=simple.interestMinorUnits);
 assert.equal(calculateDepositMaturity(deposit({compounding:'daily'}),100_000n).maturityMinorUnits,daily.maturityMinorUnits);
});
test('deposit principal, term and product state are enforced',()=>{
 assert.throws(()=>calculateDepositMaturity(deposit(),999n),/outside product limits/);
 assert.throws(()=>calculateDepositMaturity(deposit(),1000n,366),/between 0 and 365/);
 assert.throws(()=>calculateDepositMaturity(deposit({status:'paused'}),1000n),/not active/);
 assert.throws(()=>deposit({maximumPrincipalMinorUnits:999n}),/bounds/);
 assert.throws(()=>deposit({annualRateBasisPoints:100_001}),/rate/);
 assert.throws(()=>deposit({compounding:'monthly'}),/compounding/);
});
test('zero-rate deposit accrues no interest',()=>{
 assert.equal(calculateDepositMaturity(deposit({annualRateBasisPoints:0}),100_000n).interestMinorUnits,0n);
});
test('annuity loan schedule amortizes principal and clamps month-end dates',()=>{
 const schedule=calculateLoanSchedule(loan(),120_000n,'2027-01-31T12:00:00.000Z');
 assert.equal(schedule.installments.length,12);
 assert.equal(schedule.installments[0].dueAt,'2027-01-31T12:00:00.000Z');
 assert.equal(schedule.installments[1].dueAt,'2027-02-28T12:00:00.000Z');
 assert.equal(schedule.installments[2].dueAt,'2027-03-31T12:00:00.000Z');
 assert.equal(schedule.installments.at(-1).remainingPrincipalMinorUnits,0n);
 assert.equal(schedule.installments.reduce((sum,row)=>sum+row.principalMinorUnits,0n),120_000n);
 assert.ok(schedule.totalInterestMinorUnits>0n);
 assert.equal(schedule.totalRepaymentMinorUnits,120_000n+schedule.totalInterestMinorUnits);
});
test('equal-principal loan schedule has stable principal portions and decreasing total payments',()=>{
 const schedule=calculateLoanSchedule(loan({repaymentMethod:'equal_principal'}),120_000n,'2027-01-15T00:00:00.000Z');
 assert.equal(schedule.installments.length,12);
 assert.equal(schedule.scheduledPaymentMinorUnits,null);
 assert.equal(schedule.scheduledPrincipalMinorUnits,10_000n);
 assert.equal(schedule.installments.at(-1).remainingPrincipalMinorUnits,0n);
 assert.ok(schedule.installments[0].totalMinorUnits>schedule.installments.at(-1).totalMinorUnits);
 assert.equal(schedule.installments.reduce((sum,row)=>sum+row.principalMinorUnits,0n),120_000n);
});
test('zero-rate loans amortize without floating-point arithmetic',()=>{
 const schedule=calculateLoanSchedule(loan({annualRateBasisPoints:0,termMonths:3}),1000n,'2027-01-01T00:00:00.000Z');
 assert.deepEqual(schedule.installments.map(x=>x.principalMinorUnits),[334n,334n,332n]);
 assert.equal(schedule.totalInterestMinorUnits,0n);
});
test('minor-unit rounding cannot create zero-value trailing installments',()=>{
 const schedule=calculateLoanSchedule(loan({minimumPrincipalMinorUnits:1n,annualRateBasisPoints:0,termMonths:3}),1n,'2027-01-01T00:00:00.000Z');
 assert.equal(schedule.actualTermMonths,1);
 assert.equal(schedule.installments.length,1);
 assert.equal(schedule.installments[0].principalMinorUnits,1n);
 assert.equal(schedule.installments[0].remainingPrincipalMinorUnits,0n);
});
test('loan product bounds, state and schedule inputs are enforced',()=>{
 assert.throws(()=>calculateLoanSchedule(loan(),999n,'2027-01-01T00:00:00.000Z'),/outside product limits/);
 assert.throws(()=>calculateLoanSchedule(loan({status:'paused'}),1000n,'2027-01-01T00:00:00.000Z'),/not active/);
 assert.throws(()=>loan({termMonths:361}),/between 1 and 360/);
 assert.throws(()=>loan({repaymentMethod:'bullet'}),/repayment method/);
 assert.throws(()=>calculateLoanSchedule(loan((),1000n,"not-a-date"),/valid timestamp/);
});
test('loan repayment is allocated in explicit priority order and excess remains unapplied',()=>{
 const result=allocateLoanRepayment({paymentMinorUnits:1000n,feesDueMinorUnits:100n,penaltiesDueMinorUnits:50n,interestDueMinorUnits:200n,principalOutstandingMinorUnits:900n});
 assert.equal(result.appliedToFeesMinorUnits,100n);
 assert.equal(result.appliedToPenaltiesMinorUnits,50n);
 assert.equal(result.appliedToInterestMinorUnits,200n);
 assert.equal(result.appliedToPrincipalMinorUnits,650n);
 assert.equal(result.unappliedMinorUnits,0n);
});
test('loan repayment does not over-allocate or silently discard excess',()=>{
 const result=allocateLoanRepayment({paymentMinorUnits:1000n,feesDueMinorUnits:10n,interestDueMinorUnits:20n,principalOutstandingMinorUnits:30n});
 assert.equal(result.totalAppliedMinorUnits,60n);
 assert.equal(result.unappliedMinorUnits,940n);
 assert.throws(()=>allocateLoanRepayment({paymentMinorUnits:0n,principalOutstandingMinorUnits:1n}),/positive/);
 assert.throws(()=>allocateLoanRepayment({paymentMinorUnits:1n,principalOutstandingMinorUnits:-1n}),/negative/);
});
