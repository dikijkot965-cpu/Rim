import {
  allocateLoanRepayment,
  calculateDepositMaturity,
  calculateLoanSchedule,
  createDepositProduct,
  createLoanProduct
} from '../../src/domain/banking.ts';
import type {
  BankingProductStatus,
  DayCountBasis,
  DepositProductInput,
  LoanProductInput,
  LoanRepaymentInput
} from '../../src/domain/banking.ts';

const status: BankingProductStatus = 'active';
const dayCountBasis: DayCountBasis = 365;
const depositInput: DepositProductInput = {
  id: 'deposit-typecheck',
  bankId: 'bank-typecheck',
  currencyCode: 'LUNA',
  minimumPrincipalMinorUnits: 100n,
  maximumPrincipalMinorUnits: 100000n,
  annualRateBasisPoints: 500,
  termDays: 30,
  dayCountBasis,
  compounding: 'daily',
  status
};
const deposit = createDepositProduct(depositInput);
const maturity = calculateDepositMaturity(deposit, 1000n);
const loanInput: LoanProductInput = {
  id: 'loan-typecheck',
  bankId: 'bank-typecheck',
  currencyCode: 'LUNA',
  minimumPrincipalMinorUnits: 100n,
  maximumPrincipalMinorUnits: 100000n,
  annualRateBasisPoints: 1200,
  termMonths: 12,
  repaymentMethod: 'annuity',
  status
};
const loan = createLoanProduct(loanInput);
const schedule = calculateLoanSchedule(loan, 1000n, '2027-01-15T00:00:00.000Z');
const repayment: LoanRepaymentInput = {
  paymentMinorUnits: 1000n,
  feesDueMinorUnits: 10n,
  principalOutstandingMinorUnits: 900n
};
const allocation = allocateLoanRepayment(repayment);

// @ts-expect-error unsupported deposit compounding values are rejected
const invalidCompounding: DepositProductInput['compounding'] = 'weekly';
// @ts-expect-error unsupported loan repayment methods are rejected
const invalidRepayment: LoanProductInput['repaymentMethod'] = 'bullet';

void [maturity, schedule, allocation, invalidCompounding, invalidRepayment];
