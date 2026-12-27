import {
  assertCanSpend,
  calculateAccountBalance,
  calculateAvailableBalance,
  createFinancialAccount,
  createFinancialHold,
  transitionFinancialHold
} from '../../src/domain/financial-account.ts';
import type {
  AccountBalanceSnapshot,
  AccountJournalEntryInput,
  FinancialAccountInput,
  FinancialAccountOwnerType,
  FinancialAccountType,
  FinancialHoldAction,
  FinancialHoldStatus,
  SpendCheckResult
} from '../../src/domain/financial-account.ts';

const ownerType: FinancialAccountOwnerType = 'user';
const accountType: FinancialAccountType = 'liability';
const accountInput: FinancialAccountInput = {
  id: 'wallet-typecheck',
  ownerType,
  ownerId: 'user-1',
  currencyCode: 'LUNA',
  accountType,
  status: 'active'
};
const account = createFinancialAccount(accountInput);
const entries: readonly AccountJournalEntryInput[] = [
  { accountId: account.id, currencyCode: 'LUNA', side: 'credit', amountMinorUnits: 1000n }
];
const balance: bigint = calculateAccountBalance(account, entries);
const hold = createFinancialHold({
  id: 'hold-typecheck',
  accountId: account.id,
  currencyCode: 'LUNA',
  amountMinorUnits: 100n,
  expiresAt: '2027-01-01T01:00:00.000Z'
});
const snapshot: AccountBalanceSnapshot = calculateAvailableBalance(account, entries, [hold]);
const spend: SpendCheckResult = assertCanSpend(account, entries, [hold], 500n);
const action: FinancialHoldAction = 'release';
const transitioned = transitionFinancialHold(hold, action, '2027-01-01T00:30:00.000Z');
const holdStatus: FinancialHoldStatus = transitioned.status;

// @ts-expect-error account types are a closed domain union
const invalidAccountType: FinancialAccountType = 'wallet';
// @ts-expect-error hold statuses are a closed domain union
const invalidHoldStatus: FinancialHoldStatus = 'pending';

void [balance, snapshot, spend, transitioned, holdStatus, invalidAccountType, invalidHoldStatus];
