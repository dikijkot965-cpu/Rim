import {
  createMonetaryPolicyDecision,
  calculatePolicyRatePassThrough,
  derivePolicyRateProductUpdates,
  calculateOpenMarketOperation,
  calculateStandingFacilityQuote,
  assessBankReserveCompliance,
  type MonetaryPolicyDecision,
  type PolicyRatePassThroughResult,
  type BankRateProductUpdate,
  type OpenMarketOperationResult,
  type StandingFacilityQuote,
  type BankReserveComplianceAssessment
} from '../../src/domain/central-bank-policy.ts';

const decision: MonetaryPolicyDecision = createMonetaryPolicyDecision({
  id: 'policy-1',
  version: 1,
  currencyCode: 'LUN',
  previousPolicyRateBasisPoints: 800,
  policyRateBasisPoints: 900,
  reserveRatioBasisPoints: 500,
  depositFacilitySpreadBasisPoints: 100,
  lendingFacilitySpreadBasisPoints: 200,
  effectiveAt: '2026-12-28T00:00:00.000Z',
  reason: 'Policy calibration',
  decidedBy: 'rcb-chair'
});
const passThrough: PolicyRatePassThroughResult = calculatePolicyRatePassThrough({
  previousProductRateBasisPoints: 600,
  previousPolicyRateBasisPoints: 800,
  nextPolicyRateBasisPoints: 900,
  passThroughBasisPoints: 5000
});
const updates: readonly BankRateProductUpdate[] = derivePolicyRateProductUpdates({
  decision,
  products: [{
    productId: 'deposit-1',
    productType: 'deposit',
    currencyCode: 'LUN',
    annualRateBasisPoints: 500,
    passThroughBasisPoints: 5000
  }]
});
const operation: OpenMarketOperationResult = calculateOpenMarketOperation({
  operation: 'purchase',
  amountMinorUnits: '12500'
});
const quote: StandingFacilityQuote = calculateStandingFacilityQuote({
  principalMinorUnits: '100000',
  annualRateBasisPoints: 1200,
  termDays: 30,
  dayCountBasis: 360,
  feeBasisPoints: 25
});
const reserves: BankReserveComplianceAssessment = assessBankReserveCompliance({
  decision,
  bankPositions: [{
    bankId: 'bank-1',
    currencyCode: 'LUN',
    depositLiabilitiesMinorUnits: '100000',
    reserveBalanceMinorUnits: '5000'
  }]
});

// @ts-expect-error monetary policy operations accept only the two defined market actions.
calculateOpenMarketOperation({ operation: 'mint', amountMinorUnits: '1000' });
void passThrough; void updates; void operation; void quote; void reserves;
