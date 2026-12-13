import test from 'node:test';
import assert from 'node:assert/strict';
import { FinancialCoreService } from '../src/application/financial-core-service.js';
import { FinancialLedgerRepository } from '../src/infrastructure/supabase/financial-ledger-repository.js';

function fakeRepository() {
  const calls = [];
  const names = ['getMarkets','getOrderBook','getMyOrders','placeLimitOrder','cancelOrder','createMarket'];
  const repository = Object.fromEntries(names.map(name => [name, async (...args) => {
    calls.push({ name, value: args.length > 1 ? args : args[0] });
    return name === 'getMarkets' || name === 'getMyOrders' ? [] : { accepted: true };
  }]));
  return { repository, calls };
}

test('exchange reads fail closed without an authenticated RIM user', async () => {
  const { repository, calls } = fakeRepository();
  const service = new FinancialCoreService({ repository, getUser: () => null });
  assert.equal((await service.getMarkets()).ok, false);
  assert.equal((await service.getOrderBook('market-1')).ok, false);
  assert.equal((await service.getMyOrders()).ok, false);
  assert.equal(calls.length, 0);
});

test('market data validates IDs and bounded depth/history', async () => {
  const { repository, calls } = fakeRepository();
  const service = new FinancialCoreService({ repository, getUser: () => ({ id: 'u1' }) });
  assert.equal((await service.getOrderBook('market-1', { depth: 0 })).ok, false);
  assert.equal((await service.getOrderBook('market-1', { depth: 51 })).ok, false);
  assert.equal((await service.getMyOrders({ limit: 101 })).ok, false);
  assert.equal((await service.getOrderBook('market-1', { depth: 20 })).ok, true);
  assert.equal((await service.getMyOrders({ limit: 25 })).ok, true);
  assert.deepEqual(calls.map(x => x.name), ['getOrderBook','getMyOrders']);
  assert.deepEqual(calls[0].value, ['market-1',20]);
  assert.equal(calls[1].value, 25);
});

test('limit order validates side, positive exact amounts and idempotency key before RPC', async () => {
  const { repository, calls } = fakeRepository();
  const service = new FinancialCoreService({ repository, getUser: () => ({ id: 'u1' }) });
  const base = { marketId:'market-1',side:'buy',limitPriceMinorUnits:100n,quantityMinorUnits:20n,idempotencyKey:'exchange-0001' };
  assert.equal((await service.placeLimitOrder({ ...base,side:'market' })).ok, false);
  assert.equal((await service.placeLimitOrder({ ...base,limitPriceMinorUnits:0n })).ok, false);
  assert.equal((await service.placeLimitOrder({ ...base,quantityMinorUnits:0n })).ok, false);
  assert.equal((await service.placeLimitOrder({ ...base,idempotencyKey:'x' })).ok, false);
  assert.equal(calls.length, 0);
  const result = await service.placeLimitOrder({ ...base,limitPriceMinorUnits:9223372036854775807n });
  assert.equal(result.ok, true);
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].value, {
    marketId:'market-1',side:'buy',limitPriceMinorUnits:'9223372036854775807',
    quantityMinorUnits:'20',idempotencyKey:'exchange-0001',expiresAt:null
  });
});

test('limit order expiry is bounded to 30 days', async () => {
  const { repository, calls } = fakeRepository();
  const service = new FinancialCoreService({ repository, getUser: () => ({ id:'u1' }) });
  const base = { marketId:'market-1',side:'sell',limitPriceMinorUnits:100n,quantityMinorUnits:10n,idempotencyKey:'exchange-0002' };
  assert.equal((await service.placeLimitOrder({ ...base,expiresAt:'2000-01-01T00:00:00Z' })).ok,false);
  assert.equal((await service.placeLimitOrder({ ...base,expiresAt:new Date(Date.now()+31*86400000).toISOString() })).ok,false);
  assert.equal(calls.length,0);
});

test('market creation normalizes codes and rejects identical currencies', async () => {
  const { repository, calls } = fakeRepository();
  const service = new FinancialCoreService({ repository, getUser: () => ({ id:'admin' }) });
  assert.equal((await service.createMarket({ baseCurrencyCode:'LUNA',quoteCurrencyCode:'luna' })).ok,false);
  assert.equal((await service.createMarket({ baseCurrencyCode:'RUB',quoteCurrencyCode:'LUNA' })).ok,false);
  assert.equal((await service.createMarket({ baseCurrencyCode:'RUB-RIM',quoteCurrencyCode:'LUNA' })).ok,false);
  const result = await service.createMarket({ baseCurrencyCode:' luna ',quoteCurrencyCode:'qte' });
  assert.equal(result.ok,true);
  assert.deepEqual(calls[0].value,{baseCurrencyCode:'LUNA',quoteCurrencyCode:'QTE'});
});

test('exchange repository uses only authenticated RPC adapter methods and exact string amounts', async () => {
  const calls = [];
  const client = { rpc: async (name,args) => {
    calls.push({name,args});
    if (name==='rim_exchange_list_markets') return {data:[{market_id:'m1'}],error:null};
    if (name==='rim_exchange_order_book') return {data:{bids:[],asks:[]},error:null};
    if (name==='rim_exchange_my_orders') return {data:[],error:null};
    return {data:{ok:true},error:null};
  }};
  const repository = new FinancialLedgerRepository(client);
  assert.equal((await repository.getMarkets())[0].market_id,'m1');
  await repository.getOrderBook('m1',15);
  await repository.getMyOrders(30);
  await repository.placeLimitOrder({
    marketId:'m1',side:'buy',limitPriceMinorUnits:'9223372036854775807',
    quantityMinorUnits:'9007199254740993',idempotencyKey:'exchange-0003',expiresAt:null
  });
  await repository.cancelOrder('order-1');
  await repository.createMarket({baseCurrencyCode:'LUNA',quoteCurrencyCode:'QTE'});
  assert.deepEqual(calls.map(x=>x.name),[
    'rim_exchange_list_markets','rim_exchange_order_book','rim_exchange_my_orders',
    'rim_exchange_place_limit_order','rim_exchange_cancel_order','rim_exchange_create_market'
  ]);
  assert.equal(calls[3].args.p_limit_price_minor_units,'9223372036854775807');
  assert.equal(calls[3].args.p_quantity_minor_units,'9007199254740993');
});

test('exchange repository propagates server authorization and RPC errors', async () => {
  const failure = new Error('exchange_admin_required');
  const repository = new FinancialLedgerRepository({rpc:async()=>({data:null,error:failure})});
  await assert.rejects(()=>repository.createMarket({baseCurrencyCode:'LUNA',quoteCurrencyCode:'QTE'}),failure);
});
