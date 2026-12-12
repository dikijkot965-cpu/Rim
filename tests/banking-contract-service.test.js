import test from 'node:test';
import assert from 'node:assert/strict';
import { BankingService } from '../src/application/banking-service.js';
import { BankingRepository } from '../src/infrastructure/supabase/banking-repository.js';

function setup(user = { id: 'user-1' }) {
  const calls = [];
  const repository = Object.fromEntries([
    'openDeposit','listMyDeposits','closeDeposit','applyForLoan','listMyLoanApplications',
    'listLoanApplications','reviewLoanApplication','listMyLoans','listLoanInstallments','repayLoan','getLoanPayoffQuote','payoffLoan'
  ].map(name => [name, async value => { calls.push({ name, value }); return { ok: true }; }]));
  return { service: new BankingService({ repository, getUser: () => user }), calls };
}

test('deposit lifecycle rejects invalid amounts and keys before repository calls', async () => {
  const { service, calls } = setup();
  assert.equal((await service.openDeposit({ productId:'p1',amountMinorUnits:0n,idempotencyKey:'deposit-key-01' })).ok,false);
  assert.equal((await service.openDeposit({ productId:'p1',amountMinorUnits:10n,idempotencyKey:'x' })).ok,false);
  assert.equal((await service.closeDeposit({ contractId:'d1',idempotencyKey:'x' })).ok,false);
  assert.equal(calls.length,0);
});

test('deposit lifecycle passes exact bigint values and uses separate repository operations', async () => {
  const { service, calls } = setup();
  assert.equal((await service.openDeposit({ productId:'p1',amountMinorUnits:9007199254740993n,idempotencyKey:'deposit-key-01' })).ok,true);
  assert.equal((await service.listMyDeposits()).ok,true);
  assert.equal((await service.closeDeposit({ contractId:'d1',idempotencyKey:'deposit-close-01' })).ok,true);
  assert.deepEqual(calls.map(x=>x.name),['openDeposit','listMyDeposits','closeDeposit']);
  assert.equal(calls[0].value.amountMinorUnits,9007199254740993n);
});

test('loan applications validate dates, amounts and idempotency before RPC', async () => {
  const { service, calls } = setup();
  assert.equal((await service.applyForLoan({ productId:'p1',amountMinorUnits:100n,firstDueAt:'2020-01-01',idempotencyKey:'loan-apply-01' })).ok,false);
  assert.equal((await service.applyForLoan({ productId:'p1',amountMinorUnits:100n,firstDueAt:'not-a-date',idempotencyKey:'loan-apply-02' })).ok,false);
  assert.equal((await service.applyForLoan({ productId:'p1',amountMinorUnits:100n,firstDueAt:'2099-01-01',idempotencyKey:'x' })).ok,false);
  assert.equal(calls.length,0);
});

test('loan application and review flow validates decisions and passes canonical values', async () => {
  const { service, calls } = setup();
  assert.equal((await service.applyForLoan({ productId:'p1',amountMinorUnits:123456n,firstDueAt:'2099-01-01',idempotencyKey:'loan-apply-03' })).ok,true);
  assert.equal((await service.listMyLoanApplications()).ok,true);
  assert.equal((await service.listLoanApplications('bank-1')).ok,true);
  assert.equal((await service.reviewLoanApplication({ applicationId:'a1',decision:'approve',note:'ok',idempotencyKey:'loan-review-01' })).ok,true);
  assert.equal((await service.reviewLoanApplication({ applicationId:'a1',decision:'drop',idempotencyKey:'loan-review-02' })).ok,false);
  assert.equal(calls[0].value.amountMinorUnits,123456n);
  assert.equal(calls[0].value.firstDueAt,'2099-01-01');
  assert.equal(calls.at(-1).name,'reviewLoanApplication');
});

test('loan contracts expose installment reads and exact scheduled repayments', async () => {
  const { service, calls } = setup();
  assert.equal((await service.listMyLoans()).ok,true);
  assert.equal((await service.listLoanInstallments('loan-contract-1')).ok,true);
  assert.equal((await service.repayLoan({ contractId:'loan-contract-1',amountMinorUnits:200n,idempotencyKey:'loan-repay-01' })).ok,true);
  assert.equal((await service.repayLoan({ contractId:'loan-contract-1',amountMinorUnits:-1n,idempotencyKey:'loan-repay-02' })).ok,false);
  assert.equal(calls.at(-1).name,'repayLoan');
  assert.equal(calls.at(-1).value.amountMinorUnits,200n);
});

test('banking contract repository maps every command to a dedicated RPC and serializes bigint as strings', async () => {
  const calls = [];
  const repository = new BankingRepository({ rpc: async (name,args) => { calls.push({name,args}); return { data: [], error:null }; } });
  await repository.openDeposit({ productId:'p1',amountMinorUnits:9007199254740993n,idempotencyKey:'deposit-key-01' });
  await repository.applyForLoan({ productId:'p1',amountMinorUnits:9007199254740994n,firstDueAt:'2099-01-01',idempotencyKey:'loan-apply-01' });
  await repository.reviewLoanApplication({ applicationId:'a1',decision:'approve',note:'approved',idempotencyKey:'loan-review-01' });
  await repository.repayLoan({ contractId:'c1',amountMinorUnits:9007199254740995n,idempotencyKey:'loan-repay-01' });
  assert.deepEqual(calls.map(x=>x.name),[
    'rim_bank_open_deposit','rim_bank_apply_for_loan',
    'rim_bank_review_loan_application','rim_bank_repay_loan'
  ]);
  assert.equal(calls[0].args.p_amount_minor_units,'9007199254740993');
  assert.equal(calls[1].args.p_amount_minor_units,'9007199254740994');
  assert.equal(calls[3].args.p_amount_minor_units,'9007199254740995');
});


test('early payoff quote and settlement validate contract and idempotency key', async () => {
  const { service, calls } = setup();
  assert.equal((await service.getLoanPayoffQuote('')).ok,false);
  assert.equal((await service.payoffLoan({ contractId:'c1',idempotencyKey:'x' })).ok,false);
  assert.equal((await service.getLoanPayoffQuote('c1')).ok,true);
  assert.equal((await service.payoffLoan({ contractId:'c1',idempotencyKey:'loan-payoff-01' })).ok,true);
  assert.deepEqual(calls.slice(-2).map(item=>item.name),['getLoanPayoffQuote','payoffLoan']);
});

test('banking repository maps payoff quote and command to authenticated RPC names', async () => {
  const calls = [];
  const repository = new BankingRepository({ rpc: async (name,args) => { calls.push({name,args}); return { data: {}, error:null }; } });
  await repository.getLoanPayoffQuote('contract-1');
  await repository.payoffLoan({ contractId:'contract-1',idempotencyKey:'loan-payoff-01' });
  assert.deepEqual(calls,[
    {name:'rim_bank_loan_payoff_quote',args:{p_contract_id:'contract-1'}},
    {name:'rim_bank_payoff_loan',args:{p_contract_id:'contract-1',p_idempotency_key:'loan-payoff-01'}}
  ]);
});
