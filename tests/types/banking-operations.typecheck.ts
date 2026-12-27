import {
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
} from '../../src/domain/banking-operations.ts';
import type {
  BankRiskWarning,
  BuildPaymentCalendarInput,
  LoanApplicationReason,
  PaymentCalendarStatus
} from '../../src/domain/banking-operations.ts';
import type { DepositProductInput } from '../../src/domain/banking.ts';

const assessment = assessLoanApplication({
  monthlyIncomeMinorUnits: 200000n,
  proposedPaymentMinorUnits: 50000n
});
const calendarInput: BuildPaymentCalendarInput = {
  contractId: 'loan-typecheck',
  installments: [{ sequence: 1, dueAt: '2027-01-01T00:00:00.000Z', totalMinorUnits: 100n }]
};
const calendar = buildPaymentCalendar(calendarInput);
const reserve = calculateReserveRequirement({
  depositLiabilitiesMinorUnits: 10000n,
  reserveRatioBasisPoints: 500,
  reserveBalanceMinorUnits: 500n
});
const refinancing = calculateRefinancingCapacity({
  eligibleCollateralMinorUnits: 10000n,
  collateralHaircutBasisPoints: 2000,
  facilityLimitMinorUnits: 7000n,
  requestedMinorUnits: 6000n
});
const bond = calculateTreasuryBondCashflows({
  faceMinorUnits: 10000n,
  annualCouponRateBasisPoints: 500,
  periodsRemaining: 2,
  firstPaymentAt: '2027-06-30T00:00:00.000Z'
});
const fee = calculateExchangeFee({ notionalMinorUnits: 1000n, feeBasisPoints: 100 });
const dividends = distributeDividend({
  distributableProfitMinorUnits: 100n,
  payoutRatioBasisPoints: 5000,
  shareholders: [{ ownerId: 'owner-a', shares: 1n }, { ownerId: 'owner-b', shares: 2n }]
});
const positions = netInterbankTransfers([{
  id: 'transfer-1', fromBankId: 'A', toBankId: 'B', currencyCode: 'LUNA', amountMinorUnits: 10n
}]);
const risk = calculateBankRiskMetrics({
  liquidAssetsMinorUnits: 100n,
  stressedNetOutflows30dMinorUnits: 100n,
  regulatoryCapitalMinorUnits: 100n,
  riskWeightedAssetsMinorUnits: 1000n,
  nonPerformingLoansMinorUnits: 10n,
  grossLoansMinorUnits: 1000n,
  largestDepositorMinorUnits: 100n,
  totalDepositsMinorUnits: 1000n
});
const deposit: DepositProductInput = {
  id: 'deposit-typecheck',
  bankId: 'bank-typecheck',
  currencyCode: 'LUNA',
  minimumPrincipalMinorUnits: 1n,
  maximumPrincipalMinorUnits: 10000n,
  annualRateBasisPoints: 100,
  termDays: 30,
  status: 'active',
  earlyWithdrawalAllowed: true,
  earlyWithdrawalPenaltyBasisPoints: 100
};
const settlement = calculateDepositSettlement({
  product: deposit,
  principalMinorUnits: 1000n,
  openedAt: '2027-01-01T00:00:00.000Z',
  closedAt: '2027-01-02T00:00:00.000Z'
});
const lateFee: bigint = calculateLoanLateFee({
  overdueBaseMinorUnits: 1000n,
  lateFeeBasisPoints: 500,
  maximumLateFeeMinorUnits: 100n
});

// @ts-expect-error payment calendar statuses are a closed domain union
const invalidStatus: PaymentCalendarStatus = 'settled';
// @ts-expect-error loan application reasons are a closed domain union
const invalidReason: LoanApplicationReason = 'approved';
// @ts-expect-error risk warnings are a closed domain union
const invalidWarning: BankRiskWarning = 'none';

void [assessment, calendar, reserve, refinancing, bond, fee, dividends, positions, risk, settlement, lateFee, invalidStatus, invalidReason, invalidWarning];
