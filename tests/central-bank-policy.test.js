import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateOpenMarketOperation,
  calculatePolicyRatePassThrough,
  calculateStandingFacilityQuote,
  createMonetaryPolicyDecision,
  derivePolicyRateProductUpdates
} from '../src/domain/central-bank-policy.js';

const decision = (overrides = {}) => createMonetaryPolicyDecision({
  id: 'rcb-decision-2026-001',
  version: 1,
  currencyCode: 'LUNA',
  previousPolicyRateBasisPoints: 800,
  policyRateBasisPoints: 900,
  reserveRatioBasisPoints: 500,
  depositFacilitySpreadBasisPoints: 100,
  lendingFacilitySpreadBasisPoints: 200,
  effectiveAt: '2026-12-15T00:00:00.000Z',
  reason: 'Policy calibration test',
  decidedBy: 'rcb-chair',
  ...overrides
});

test('policy decision snapshots a valid interest-rate corridor and reserve ratio', () => {
  const value = decision();
  assert.equal(value.changeBasisPoints, 100);
  assert.equal(value.depositFacilityRateBasisPoints, 800);
  assert.equal(value.policyRateBasisPoints, 900);
  assert.equal(value.lendingFacilityRateBasisPoints, 1100);
  assert.equal(value.reserveRatioBasisPoints, 500);
  assert.equal(Object.isFrozen(value), true);
});

test('policy decision rejects invalid authority, rates, corridor and timestamp', () => {
  assert.throws(() => decision({ decidedBy: ' ' }), /authority/i);
  assert.throws(() => decision({ depositFacilitySpreadBasisPoints: 901 }), /negative/);
  assert.throws(() => decision({ lendingFacilitySpreadBasisPoints: 100000 }), /maximum/);
  assert.throws(() => decision({ reserveRatioBasisPoints: 10001 }), /integer/);
  assert.throws(() => decision({ effectiveAt: 'not-a-date' }), /timestamp/);
  assert.throws(() => decision({ effectiveAt: null }), /timestamp/);
  assert.throws(() => decision({ effectiveAt: '2030-02-31T00:00:00.000Z' }), /calendar/);
  assert.throws(() => decision({ effectiveAt: '2030-01-01' }), /timestamp/);
});

test('policy-rate pass-through applies a proportional increase and decrease exactly', () => {
  const increase = calculatePolicyRatePassThrough({
    previousProductRateBasisPoints: 600,
    previousPolicyRateBasisPoints: 800,
    nextPolicyRateBasisPoints: 1000,
    passThroughBasisPoints: 5000
  });
  assert.equal(increase.nextProductRateBasisPoints, 700);
  assert.equal(increase.appliedChangeBasisPoints, 100);

  const decrease = calculatePolicyRatePassThrough({
    previousProductRateBasisPoints: 700,
    previousPolicyRateBasisPoints: 1000,
    nextPolicyRateBasisPoints: 800,
    passThroughBasisPoints: 10000
  });
  assert.equal(decrease.nextProductRateBasisPoints, 500);
  assert.equal(decrease.appliedChangeBasisPoints, -200);
});

test('policy-rate pass-through uses half-even rounding and reports floor/cap constraints', () => {
  const rounded = calculatePolicyRatePassThrough({
    previousProductRateBasisPoints: 100,
    previousPolicyRateBasisPoints: 0,
    nextPolicyRateBasisPoints: 1,
    passThroughBasisPoints: 5000
  });
  assert.equal(rounded.nextProductRateBasisPoints, 100);

  const capped = calculatePolicyRatePassThrough({
    previousProductRateBasisPoints: 990,
    previousPolicyRateBasisPoints: 800,
    nextPolicyRateBasisPoints: 1000,
    passThroughBasisPoints: 10000,
    maximumProductRateBasisPoints: 1000
  });
  assert.equal(capped.nextProductRateBasisPoints, 1000);
  assert.equal(capped.constrained, true);
});

test('policy transmission produces stable, currency-scoped proposals without mutating contracts', () => {
  const products = [
    { productId: 'loan-b', productType: 'loan', currencyCode: 'LUNA', annualRateBasisPoints: 1200, passThroughBasisPoints: 10000 },
    { productId: 'deposit-a', productType: 'deposit', currencyCode: 'LUNA', annualRateBasisPoints: 500, passThroughBasisPoints: 5000 }
  ];
  const result = derivePolicyRateProductUpdates({ decision: decision(), products });
  assert.deepEqual(result.map(row => row.productId), ['deposit-a', 'loan-b']);
  assert.equal(result[0].nextRateBasisPoints, 550);
  assert.equal(result[1].nextRateBasisPoints, 1300);
  assert.equal(products[0].annualRateBasisPoints, 1200);
  assert.throws(() => derivePolicyRateProductUpdates({
    decision: decision(), products: [products[0], products[0]]
  }), /unique/);
  assert.throws(() => derivePolicyRateProductUpdates({
    decision: decision(), products: [{ ...products[0], currencyCode: 'RUB-RIM' }]
  }), /currencies must match/);
});

test('open-market purchases inject and sales absorb liquidity using signed integer amounts', () => {
  assert.equal(calculateOpenMarketOperation({
    operation: 'purchase', amountMinorUnits: '12500'
  }).bankingSystemLiquidityDeltaMinorUnits, '12500');
  assert.equal(calculateOpenMarketOperation({
    operation: 'sale', amountMinorUnits: '12500'
  }).bankingSystemLiquidityDeltaMinorUnits, '-12500');
  assert.throws(() => calculateOpenMarketOperation({ operation: 'purchase', amountMinorUnits: 0 }), /positive/);
});

test('standing facility quote uses exact minor-unit arithmetic and explicit day-count basis', () => {
  const quote = calculateStandingFacilityQuote({
    principalMinorUnits: '100000',
    annualRateBasisPoints: 1200,
    termDays: 30,
    dayCountBasis: 360,
    feeBasisPoints: 25
  });
  assert.equal(quote.interestMinorUnits, '1000');
  assert.equal(quote.feeMinorUnits, '250');
  assert.equal(quote.totalRepaymentMinorUnits, '101250');
  assert.throws(() => calculateStandingFacilityQuote({
    principalMinorUnits: '100', annualRateBasisPoints: 100, termDays: 1, dayCountBasis: 364
  }), /day-count basis/i);
});


test('reserve compliance aggregates ledger-derived bank positions with exact minor-unit arithmetic', async () => {
  const { assessBankReserveCompliance } = await import('../src/domain/central-bank-policy.js');
  const positions = [
    { bankId: 'bank-b', currencyCode: 'LUN', depositLiabilitiesMinorUnits: '200000', reserveBalanceMinorUnits: '8000' },
    { bankId: 'bank-a', currencyCode: 'LUN', depositLiabilitiesMinorUnits: '100000', reserveBalanceMinorUnits: '5000' },
    { bankId: 'bank-c', currencyCode: 'LUN', depositLiabilitiesMinorUnits: '50000', reserveBalanceMinorUnits: '4000' }
  ];
  const assessment = assessBankReserveCompliance({ decision: decision(), bankPositions: positions });
  assert.deepEqual(assessment.banks.map(row => row.bankId), ['bank-a', 'bank-b', 'bank-c']);
  assert.equal(assessment.banks[0].requiredReserveMinorUnits, '5000');
  assert.equal(assessment.banks[0].compliant, true);
  assert.equal(assessment.banks[1].requiredReserveMinorUnits, '10000');
  assert.equal(assessment.banks[1].shortfallMinorUnits, '2000');
  assert.equal(assessment.totals.requiredReserveMinorUnits, '17500');
  assert.equal(assessment.totals.actualReserveMinorUnits, '17000');
  assert.equal(assessment.totals.shortfallMinorUnits, '2000');
  assert.equal(assessment.totals.surplusMinorUnits, '1500');
  assert.equal(assessment.totals.compliant, false);
  assert.equal(positions[0].reserveBalanceMinorUnits, '8000');
});

test('reserve compliance rejects duplicate banks, mixed currencies and negative ledger balances', async () => {
  const { assessBankReserveCompliance } = await import('../src/domain/central-bank-policy.js');
  const position = { bankId: 'bank-a', currencyCode: 'LUN', depositLiabilitiesMinorUnits: '100', reserveBalanceMinorUnits: '5' };
  assert.throws(() => assessBankReserveCompliance({
    decision: decision(), bankPositions: [position, position]
  }), /unique/);
  assert.throws(() => assessBankReserveCompliance({
    decision: decision(), bankPositions: [{ ...position, currencyCode: 'RUB-RIM' }]
  }), /currencies must match/);
  assert.throws(() => assessBankReserveCompliance({
    decision: decision(), bankPositions: [{ ...position, reserveBalanceMinorUnits: '-1' }]
  }), /non-negative/);
});
