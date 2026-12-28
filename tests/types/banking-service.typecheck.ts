import {
  BankingService,
  type BankingServiceResult,
  type CreateDepositProductCommand,
  type CreateLoanProductCommand
} from '../../src/application/banking-service.ts';
import { BankingRepository, type BankingRpcClient } from '../../src/infrastructure/supabase/banking-repository.ts';

const client: BankingRpcClient = {
  rpc: async (_name, _args) => ({ data: { ok: true }, error: null })
};
const repository = new BankingRepository(client);
const service = new BankingService({ repository, getUser: async () => ({ id: 'user-1' }) });
const deposit: CreateDepositProductCommand = {
  bankId: 'bank-1', currencyCode: 'LUNA', name: 'Fixed deposit',
  minimumPrincipalMinorUnits: 100n, maximumPrincipalMinorUnits: 100000n,
  annualRateBasisPoints: 800, termDays: 180, dayCountBasis: 365, compounding: 'simple',
  earlyWithdrawalAllowed: false, earlyWithdrawalPenaltyBasisPoints: 0
};
const loan: CreateLoanProductCommand = {
  bankId: 'bank-1', currencyCode: 'LUNA', name: 'Consumer loan',
  minimumPrincipalMinorUnits: 100n, maximumPrincipalMinorUnits: 100000n,
  annualRateBasisPoints: 1200, termMonths: 24, repaymentMethod: 'annuity',
  originationFeeBasisPoints: 100, earlyRepaymentAllowed: false,
  lateFeeBasisPoints: 50, maximumLateFeeMinorUnits: 1000n
};
const result: Promise<BankingServiceResult<unknown>> = service.createDepositProduct(deposit);
void service.createLoanProduct(loan);
void service.applyForLoan({
  productId: 'loan-1', amountMinorUnits: '10000',
  firstDueAt: '2030-01-15', idempotencyKey: 'bank-loan-2026-01'
});
// @ts-expect-error a product's money amounts must be integer minor units, not decimal currency.
void service.openDeposit({ productId: 'deposit-1', amountMinorUnits: '10.50', idempotencyKey: 'bank-deposit-2026' });
// @ts-expect-error bank staff roles are closed and do not accept arbitrary role strings.
void service.addMember({ bankId: 'bank-1', userId: 'user-2', role: 'owner' });
void result;
