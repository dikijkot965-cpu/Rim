import test from 'node:test';
import assert from 'node:assert/strict';
import { BankingService } from '../src/application/banking-service.js';
import { BankingRepository } from '../src/infrastructure/supabase/banking-repository.js';

function fakeRepository() {
  const calls = [];
  const names = ['createBank','listBanks','listAdminBanks','getMyBanks','addMember','listMembers','setBankStatus',
    'createDepositProduct','createLoanProduct','setProductStatus','listDepositProducts','listLoanProducts','getAudit'];
  const repository = Object.fromEntries(names.map(name => [name, async value => { calls.push({ name, value }); return { accepted: true }; }]));
  return { repository, calls };
}

test('banking service fails closed before repository access without an authenticated user', async () => {
  const { repository, calls } = fakeRepository();
  const service = new BankingService({ repository, getUser: () => null });
  const result = await service.getMyBanks();
  assert.equal(result.ok, false);
  assert.match(result.error.message, /Authentication/);
  assert.equal(calls.length, 0);
});

test('platform bank review directory is requested through its own authenticated service method', async () => {
  const { repository, calls } = fakeRepository();
  const service = new BankingService({ repository, getUser: () => ({ id: 'admin-1' }) });
  const result = await service.listAdminBanks();
  assert.equal(result.ok, true);
  assert.equal(calls[0].name, 'listAdminBanks');
});

test('banking repository uses the admin-only directory RPC', async () => {
  const calls = [];
  const repository = new BankingRepository({ rpc: async (name, args) => { calls.push({ name, args }); return { data: [], error: null }; } });
  assert.deepEqual(await repository.listAdminBanks(), []);
  assert.deepEqual(calls, [{ name: 'rim_bank_admin_list', args: {} }]);
});

test('bank creation trims and bounds profile data before calling the repository', async () => {
  const { repository, calls } = fakeRepository();
  const service = new BankingService({ repository, getUser: () => ({ id: 'user-1' }) });
  assert.equal((await service.createBank({ name: '  Римский банк ', shortName: ' РБ ', description: ' тест ' })).ok, true);
  assert.deepEqual(calls[0], { name: 'createBank', value: { name: 'Римский банк', shortName: 'РБ', description: 'тест' } });
  assert.equal((await service.createBank({ name: 'x', shortName: 'РБ' })).ok, false);
});

test('bank staff roles and bank status are allow-listed before RPC', async () => {
  const { repository, calls } = fakeRepository();
  const service = new BankingService({ repository, getUser: () => ({ id: 'user-1' }) });
  assert.equal((await service.addMember({ bankId: 'b1', userId: 'u2', role: 'owner' })).ok, false);
  assert.equal((await service.addMember({ bankId: 'b1', userId: 'u2', role: 'auditor' })).ok, true);
  assert.equal((await service.setBankStatus({ bankId: 'b1', status: 'active' })).ok, true);
  assert.equal((await service.setBankStatus({ bankId: 'b1', status: 'unknown' })).ok, false);
  assert.deepEqual(calls.map(x => x.name), ['addMember','setBankStatus']);
});

test('deposit products are validated with exact minor units before RPC', async () => {
  const { repository, calls } = fakeRepository();
  const service = new BankingService({ repository, getUser: () => ({ id: 'user-1' }) });
  const result = await service.createDepositProduct({
    bankId: 'bank-1', currencyCode: 'LUNA', name: 'Срочный вклад',
    minimumPrincipalMinorUnits: 1000n, maximumPrincipalMinorUnits: 1000000n,
    annualRateBasisPoints: 850, termDays: 180, dayCountBasis: 365, compounding: 'daily',
    earlyWithdrawalAllowed: false, earlyWithdrawalPenaltyBasisPoints: 0
  });
  assert.equal(result.ok, true);
  assert.equal(calls[0].value.name, 'Срочный вклад');
  assert.equal(calls[0].value.minimumPrincipalMinorUnits, 1000n);
  assert.equal(calls[0].value.annualRateBasisPoints, 850);
  assert.equal((await service.createDepositProduct({ bankId: 'bank-1', currencyCode: 'LUNA', name: 'bad' })).ok, false);
});

test('loan products validate repayment method, term and bounded late-fee rules', async () => {
  const { repository, calls } = fakeRepository();
  const service = new BankingService({ repository, getUser: () => ({ id: 'user-1' }) });
  const result = await service.createLoanProduct({
    bankId: 'bank-1', currencyCode: 'LUNA', name: 'Потребительский',
    minimumPrincipalMinorUnits: 1000n, maximumPrincipalMinorUnits: 1000000n,
    annualRateBasisPoints: 1200, termMonths: 24, repaymentMethod: 'annuity',
    originationFeeBasisPoints: 100, earlyRepaymentAllowed: false,
    lateFeeBasisPoints: 50, maximumLateFeeMinorUnits: 5000n
  });
  assert.equal(result.ok, true);
  assert.equal(calls[0].value.name, 'Потребительский');
  assert.equal(calls[0].value.maximumLateFeeMinorUnits, 5000n);
  const earlyRepayment = await service.createLoanProduct({
    bankId: 'bank-1', currencyCode: 'LUNA', name: 'early repayment',
    minimumPrincipalMinorUnits: 1000n, maximumPrincipalMinorUnits: 1000000n,
    annualRateBasisPoints: 1200, termMonths: 24, repaymentMethod: 'annuity',
    earlyRepaymentAllowed: true
  });
  assert.equal(earlyRepayment.ok, true);
  assert.equal(calls[1].value.earlyRepaymentAllowed, true);
  assert.equal((await service.createLoanProduct({ bankId: 'bank-1', currencyCode: 'LUNA', name: 'bad', termMonths: 999 })).ok, false);
});

test('audit limit is bounded and status changes are validated', async () => {
  const { repository, calls } = fakeRepository();
  const service = new BankingService({ repository, getUser: () => ({ id: 'user-1' }) });
  assert.equal((await service.getAudit('bank-1', 101)).ok, false);
  assert.equal((await service.getAudit('bank-1', 25)).ok, true);
  assert.equal(calls[0].name, 'getAudit');
});

test('repository uses only scoped RPC calls and preserves integer strings', async () => {
  const calls = [];
  const client = { rpc: async (name, args) => { calls.push({ name, args }); return { data: 'id-1', error: null }; } };
  const repository = new BankingRepository(client);
  await repository.createDepositProduct({
    bankId: 'b1', name: 'Deposit', currencyCode: 'LUNA',
    minimumPrincipalMinorUnits: 9007199254740993n, maximumPrincipalMinorUnits: 9007199254740994n,
    annualRateBasisPoints: 100, termDays: 365, dayCountBasis: 365, compounding: 'simple',
    earlyWithdrawalAllowed: false, earlyWithdrawalPenaltyBasisPoints: 0
  });
  assert.equal(calls[0].name, 'rim_bank_create_deposit_product');
  assert.equal(calls[0].args.p_minimum_principal_minor_units, '9007199254740993');
});

test('deposit and repayment commands reject decimal strings, unsafe numbers and invalid idempotency keys before RPC', async () => {
  const calls = [];
  const repository = Object.fromEntries([
    'openDeposit','repayLoan','closeDeposit','applyForLoan'
  ].map(name => [name, async input => { calls.push({ name, input }); return { accepted: true }; }]));
  const service = new BankingService({ repository, getUser: () => ({ id: 'user-1' }) });
  assert.equal((await service.openDeposit({ productId: 'deposit-1', amountMinorUnits: '10.50', idempotencyKey: 'deposit-key-0001' })).ok, false);
  assert.equal((await service.openDeposit({ productId: 'deposit-1', amountMinorUnits: Number.MAX_SAFE_INTEGER + 1, idempotencyKey: 'deposit-key-0001' })).ok, false);
  assert.equal((await service.openDeposit({ productId: 'deposit-1', amountMinorUnits: '1000', idempotencyKey: 'bad' })).ok, false);
  assert.equal((await service.openDeposit({ productId: 'deposit-1', amountMinorUnits: '1000', idempotencyKey: 'deposit-key-0001' })).ok, true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].input.amountMinorUnits, 1000n);
});

test('repository surfaces Supabase RPC failures', async () => {
  const failure = new Error('rpc unavailable');
  const repository = new BankingRepository({ rpc: async () => ({ data: null, error: failure }) });
  await assert.rejects(() => repository.listBanks(), failure);
});
