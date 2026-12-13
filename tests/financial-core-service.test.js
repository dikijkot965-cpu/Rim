import test from 'node:test';
import assert from 'node:assert/strict';
import { FinancialCoreService } from '../src/application/financial-core-service.js';
import { FinancialLedgerRepository } from '../src/infrastructure/supabase/financial-ledger-repository.js';

function fakeRepository() {
  const calls = [];
  const repository = Object.fromEntries([
    'getCurrencies','getMyAccounts','getMyTransactions','openWallet','transfer','createHold','releaseHold','createCurrency','issueToUser','getPaymentInstructions','getMyCashRequests','createCashRequest','adminSetPaymentInstructions','adminListCashRequests','adminReviewCashRequest'
  ].map(name => [name, async value => { calls.push({ name, value }); return { accepted: true }; }]));
  return { repository, calls };
}

test('financial service fails closed without an authenticated user', async () => {
  const { repository, calls } = fakeRepository();
  const service = new FinancialCoreService({ repository, getUser: () => null });
  const result = await service.openWallet('LUNA');
  assert.equal(result.ok, false);
  assert.match(result.error.message, /Authentication/);
  assert.equal(calls.length, 0);
});

test('currency catalogue is authenticated and read through the dedicated RPC adapter', async () => {
  const { repository, calls } = fakeRepository();
  const service = new FinancialCoreService({ repository, getUser: () => ({ id: 'user-1' }) });
  assert.equal((await service.getCurrencies()).ok, true);
  assert.equal(calls[0].name, 'getCurrencies');
});

test('wallet lookup and open normalize currency codes', async () => {
  const { repository, calls } = fakeRepository();
  const service = new FinancialCoreService({ repository, getUser: () => ({ id: 'user-1' }) });
  assert.equal((await service.getMyAccounts()).ok, true);
  assert.equal((await service.openWallet(' luna ')).ok, true);
  assert.deepEqual(calls.map(x => x.name), ['getMyAccounts','openWallet']);
  assert.equal(calls[1].value, 'LUNA');
});

test('transaction history requires authentication and enforces a bounded limit', async () => {
  const { repository, calls } = fakeRepository();
  const signedOut = new FinancialCoreService({ repository, getUser: () => null });
  assert.equal((await signedOut.getMyTransactions()).ok, false);
  const service = new FinancialCoreService({ repository, getUser: () => ({ id: 'u1' }) });
  assert.equal((await service.getMyTransactions({ limit: 0 })).ok, false);
  assert.equal((await service.getMyTransactions({ limit: 101 })).ok, false);
  assert.equal((await service.getMyTransactions({ limit: 25 })).ok, true);
  assert.deepEqual(calls, [{ name: 'getMyTransactions', value: 25 }]);
});

test('transfer rejects self-transfer, invalid amounts and unsafe idempotency keys before RPC', async () => {
  const { repository, calls } = fakeRepository();
  const service = new FinancialCoreService({ repository, getUser: () => ({ id: 'u1' }) });
  const self = await service.transfer({ recipientUserId: 'u1', currencyCode: 'LUNA', amountMinorUnits: 1n, idempotencyKey: 'request-0001' });
  const zero = await service.transfer({ recipientUserId: 'u2', currencyCode: 'LUNA', amountMinorUnits: 0n, idempotencyKey: 'request-0002' });
  const badKey = await service.transfer({ recipientUserId: 'u2', currencyCode: 'LUNA', amountMinorUnits: 1n, idempotencyKey: 'x' });
  assert.equal(self.ok, false);
  assert.equal(zero.ok, false);
  assert.equal(badKey.ok, false);
  assert.equal(calls.length, 0);
});

test('transfer passes exact integer strings to repository', async () => {
  const { repository, calls } = fakeRepository();
  const service = new FinancialCoreService({ repository, getUser: () => ({ id: 'u1' }) });
  const result = await service.transfer({
    recipientUserId: 'u2', currencyCode: 'luna',
    amountMinorUnits: 9007199254740993n, idempotencyKey: 'transfer-0001'
  });
  assert.equal(result.ok, true);
  assert.deepEqual(calls[0], {
    name: 'transfer',
    value: {
      recipientUserId: 'u2', currencyCode: 'LUNA',
      amountMinorUnits: '9007199254740993', idempotencyKey: 'transfer-0001'
    }
  });
});

test('hold expiry must be future and release is owner-scoped by server RPC', async () => {
  const { repository, calls } = fakeRepository();
  const service = new FinancialCoreService({ repository, getUser: () => ({ id: 'u1' }) });
  const invalid = await service.createHold({
    currencyCode: 'LUNA', amountMinorUnits: 10n,
    idempotencyKey: 'hold-000001', expiresAt: '2000-01-01T00:00:00Z'
  });
  assert.equal(invalid.ok, false);
  assert.equal((await service.releaseHold('hold-id')).ok, true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].name, 'releaseHold');
});

test('currency issuance API validates values but relies on database admin authorization', async () => {
  const { repository, calls } = fakeRepository();
  const service = new FinancialCoreService({ repository, getUser: () => ({ id: 'u1' }) });
  const result = await service.createCurrency({
    currencyCode: 'LUNA', name: 'Римская Луна', symbol: 'Ł',
    fractionDigits: 2, maxSupplyMinorUnits: 100000n
  });
  assert.equal(result.ok, true);
  assert.equal(calls[0].value.maxSupplyMinorUnits, '100000');
});

test('Supabase repository uses RPC only and serializes exact amounts', async () => {
  const calls = [];
  const client = { rpc: async (name, args) => { calls.push({ name, args }); return { data: { ok: true }, error: null }; } };
  const repository = new FinancialLedgerRepository(client);
  const result = await repository.transfer({
    recipientUserId: 'u2', currencyCode: 'LUNA',
    amountMinorUnits: '9223372036854775807', idempotencyKey: 'transfer-0003'
  });
  assert.deepEqual(result, { ok: true });
  assert.equal(calls[0].name, 'rim_finance_transfer');
  assert.equal(calls[0].args.p_amount_minor_units, '9223372036854775807');
});

test('repository reads active currencies through the catalogue RPC', async () => {
  const calls = [];
  const repository = new FinancialLedgerRepository({
    rpc: async (name, args) => { calls.push({ name, args }); return { data: [{ currency_code: 'RUB-RIM' }], error: null }; }
  });
  const currencies = await repository.getCurrencies();
  assert.equal(currencies[0].currency_code, 'RUB-RIM');
  assert.deepEqual(calls, [{ name: 'rim_finance_list_currencies', args: undefined }]);
});

test('repository reads bounded history through the account-scoped RPC', async () => {
  const calls = [];
  const repository = new FinancialLedgerRepository({
    rpc: async (name, args) => {
      calls.push({ name, args });
      return { data: [{ transaction_id: 'tx-1', amount_minor_units: '1250' }], error: null };
    }
  });
  const rows = await repository.getMyTransactions(40);
  assert.equal(rows[0].transaction_id, 'tx-1');
  assert.deepEqual(calls, [{ name: 'rim_finance_my_transactions', args: { p_limit: 40 } }]);
});

test('repository surfaces Supabase errors without swallowing them', async () => {
  const failure = new Error('rpc unavailable');
  const repository = new FinancialLedgerRepository({ rpc: async () => ({ data: null, error: failure }) });
  await assert.rejects(() => repository.openWallet('LUNA'), failure);
});

test('cash request service rejects unauthenticated, invalid and non-positive requests before RPC', async () => {
  const { repository, calls } = fakeRepository();
  const signedOut = new FinancialCoreService({ repository, getUser: () => null });
  assert.equal((await signedOut.createCashRequest({ direction:'deposit',currencyCode:'RUB',amountMinorUnits:100n,method:'phone_transfer',payoutDetails:'+70000000000',idempotencyKey:'cash-dep-0001' })).ok, false);
  const service = new FinancialCoreService({ repository, getUser: () => ({ id:'u1' }) });
  assert.equal((await service.createCashRequest({ direction:'other',currencyCode:'LUNA',amountMinorUnits:100n,method:'phone_transfer',payoutDetails:'+70000000000',idempotencyKey:'cash-dep-0002' })).ok, false);
  assert.equal((await service.createCashRequest({ direction:'withdrawal',currencyCode:'LUNA',amountMinorUnits:0n,method:'phone_transfer',payoutDetails:'+70000000000',idempotencyKey:'cash-out-0001' })).ok, false);
  assert.equal((await service.createCashRequest({ direction:'deposit',currencyCode:'LUNA',amountMinorUnits:100n,method:'phone_transfer',payoutDetails:'+70000000000',idempotencyKey:'cash-dep-0003' })).ok, false);
  assert.equal(calls.length, 0);
});

test('cash request service normalizes currency and passes exact minor units with idempotency key', async () => {
  const { repository, calls } = fakeRepository();
  const service = new FinancialCoreService({ repository, getUser: () => ({ id:'u1' }) });
  const result = await service.createCashRequest({
    direction:'withdrawal',currencyCode:' rub ',amountMinorUnits:9007199254740993n,
    method:'phone_transfer',payoutDetails:'+79990000000',idempotencyKey:'cash-out-0002'
  });
  assert.equal(result.ok, true);
  assert.deepEqual(calls[0], { name:'createCashRequest', value:{
    direction:'withdrawal',currencyCode:'RUB-RIM',amountMinorUnits:'9007199254740993',
    method:'phone_transfer',payoutDetails:'+79990000000',idempotencyKey:'cash-out-0002'
  }});
});

test('admin cash request actions are validated and delegated to server authorization', async () => {
  const { repository, calls } = fakeRepository();
  const service = new FinancialCoreService({ repository, getUser: () => ({ id:'u1' }) });
  assert.equal((await service.adminSetPaymentInstructions({currencyCode:'RUB',method:'phone_transfer',details:'+79990000000'})).ok,true);
  assert.equal((await service.adminSetPaymentInstructions({currencyCode:'LUNA',method:'phone_transfer',details:'+79990000000'})).ok,false);
  assert.equal((await service.adminListCashRequests({status:'pending',limit:50})).ok,true);
  assert.equal((await service.adminReviewCashRequest({requestId:'request-0001',decision:'settle'})).ok,true);
  assert.deepEqual(calls.map(x=>x.name),['adminSetPaymentInstructions','adminListCashRequests','adminReviewCashRequest']);
});
