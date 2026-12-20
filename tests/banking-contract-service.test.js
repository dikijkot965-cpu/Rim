import test from 'node:test';
import assert from 'node:assert/strict';
import { BankingService } from '../src/application/banking-service.js';
import { BankingRepository } from '../src/infrastructure/supabase/banking-repository.js';

function serviceFixture(user = { id: 'borrower-1' }) {
  const calls = [];
  const names = [
    'openDeposit','listMyDeposits','closeDeposit','applyForLoan','listMyLoanApplications',
    'listLoanApplications','reviewLoanApplication','listMyLoans','listLoanInstallments',
    'getLoanPayoffQuote','payoffLoan','repayLoan'
  ];
  const repository = Object.fromEntries(names.map(name => [name, async input => {
    calls.push({ name, input });
    return { accepted: true };
  }]));
  return { service: new BankingService({ repository, getUser: async () => user }), calls };
}

test('deposit lifecycle validates positive int64 amounts and idempotency before repository calls', async () => {
  const { service, calls } = serviceFixture();
  assert.equal((await service.openDeposit({ productId: 'deposit-1', amountMinorUnits: '25000', idempotencyKey: 'deposit-key-01' })).ok, true);
  assert.equal(calls[0].input.amountMinorUnits, 25000n);
  assert.equal((await service.openDeposit({ productId: 'deposit-1', amountMinorUnits: '0', idempotencyKey: 'deposit-key-02' })).ok, false);
  assert.equal((await service.openDeposit({ productId: 'deposit-1', amountMinorUnits: true, idempotencyKey: 'deposit-key-04' })).ok, false);
  assert.equal((await service.openDeposit({ productId: 'deposit-1', amountMinorUnits: ' 25000 ', idempotencyKey: 'deposit-key-05' })).ok, false);
  assert.equal((await service.openDeposit({ productId: 'deposit-1', amountMinorUnits: '9223372036854775808', idempotencyKey: 'deposit-key-03' })).ok, false);
  assert.equal((await service.closeDeposit({ contractId: 'contract-1', idempotencyKey: 'bad' })).ok, false);
  assert.equal(calls.length, 1);
});

test('loan application validates calendar dates and review decisions', async () => {
  const { service, calls } = serviceFixture();
  const tomorrow = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
  assert.equal((await service.applyForLoan({ productId: 'loan-1', amountMinorUnits: '10000', firstDueAt: tomorrow, idempotencyKey: 'loan-apply-01' })).ok, true);
  assert.equal(calls[0].input.firstDueAt, tomorrow);
  assert.equal((await service.applyForLoan({ productId: 'loan-1', amountMinorUnits: '10000', firstDueAt: '2026-02-31', idempotencyKey: 'loan-apply-02' })).ok, false);
  assert.equal((await service.reviewLoanApplication({ applicationId: 'app-1', decision: 'maybe', idempotencyKey: 'loan-review-01' })).ok, false);
  assert.equal((await service.reviewLoanApplication({ applicationId: 'app-1', decision: 'approve', note: 'reviewed', idempotencyKey: 'loan-review-02' })).ok, true);
  assert.equal(calls[1].input.decision, 'approve');
  assert.equal(calls.length, 2);
});

test('loan repayment and payoff commands never accept zero, float or malformed idempotency values', async () => {
  const { service, calls } = serviceFixture();
  assert.equal((await service.repayLoan({ contractId: 'loan-contract-1', amountMinorUnits: 10.5, idempotencyKey: 'repay-key-01' })).ok, false);
  assert.equal((await service.repayLoan({ contractId: 'loan-contract-1', amountMinorUnits: '0', idempotencyKey: 'repay-key-02' })).ok, false);
  assert.equal((await service.payoffLoan({ contractId: 'loan-contract-1', idempotencyKey: 'x' })).ok, false);
  assert.equal((await service.repayLoan({ contractId: 'loan-contract-1', amountMinorUnits: '1250', idempotencyKey: 'repay-key-03' })).ok, true);
  assert.equal(calls[0].input.amountMinorUnits, 1250n);
  assert.equal((await service.payoffLoan({ contractId: 'loan-contract-1', idempotencyKey: 'payoff-key-01' })).ok, true);
  assert.equal(calls[1].name, 'payoffLoan');
});

test('bank contract reads require authentication', async () => {
  const { service } = serviceFixture(null);
  assert.equal((await service.listMyDeposits()).ok, false);
  assert.equal((await service.listMyLoans()).ok, false);
  assert.equal((await service.listMyLoanApplications()).ok, false);
});

test('banking repository maps contract lifecycle to server-authoritative RPCs', async () => {
  const calls = [];
  const repository = new BankingRepository({ rpc: async (name, args) => {
    calls.push({ name, args });
    return { data: { ok: true }, error: null };
  } });
  await repository.openDeposit({ productId: 'p1', amountMinorUnits: 100n, idempotencyKey: 'deposit-key-01' });
  await repository.closeDeposit({ contractId: 'd1', idempotencyKey: 'deposit-key-02' });
  await repository.applyForLoan({ productId: 'p2', amountMinorUnits: 200n, firstDueAt: '2027-01-15', idempotencyKey: 'loan-key-01' });
  await repository.reviewLoanApplication({ applicationId: 'a1', decision: 'approve', note: 'ok', idempotencyKey: 'review-key-01' });
  await repository.getLoanPayoffQuote('l1');
  await repository.payoffLoan({ contractId: 'l1', idempotencyKey: 'payoff-key-01' });
  await repository.repayLoan({ contractId: 'l1', amountMinorUnits: 300n, idempotencyKey: 'repay-key-01' });
  assert.deepEqual(calls.map(call => call.name), [
    'rim_bank_open_deposit','rim_bank_close_deposit','rim_bank_apply_for_loan',
    'rim_bank_review_loan_application','rim_bank_loan_payoff_quote','rim_bank_payoff_loan','rim_bank_repay_loan'
  ]);
  assert.equal(calls[0].args.p_amount_minor_units, '100');
  assert.equal(calls[2].args.p_first_due_at, '2027-01-15');
  assert.equal(calls[6].args.p_amount_minor_units, '300');
});
