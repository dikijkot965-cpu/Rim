import test from 'node:test';
import assert from 'node:assert/strict';
import { createLimitOrder, matchLimitOrders } from '../src/domain/exchange-order-book.js';
const order=(id,side,ownerId,price,quantity,createdAt='2027-01-01T10:00:00.000Z',overrides={})=>createLimitOrder({id,marketId:'PMIZ',ownerId,side,quoteCurrencyCode:'LUNA',limitPriceMinorUnits:BigInt(price),quantityUnits:BigInt(quantity),createdAt,...overrides});

test('limit orders validate positive price, quantity, side and expiry',()=>{
 assert.throws(()=>order('x','hold','u1',10,1),/side/);
 assert.throws(()=>order('x','buy','u1',0,1),/positive/);
 assert.throws(()=>order('x','sell','u1',10,0),/positive/);
 assert.throws(()=>order('x','buy','u1',10,1,'2027-01-01T10:00:00.000Z',{expiresAt:'2027-01-01T10:00:00.000Z'}),/after creation/);
});
test('crossing orders execute at the older resting order price and preserve partial quantity',()=>{
 const buy=order('buy-1','buy','buyer',120,10,'2027-01-01T10:01:00.000Z');
 const sell=order('sell-1','sell','seller',100,4,'2027-01-01T10:00:00.000Z');
 const result=matchLimitOrders([buy],[sell],{asOf:'2027-01-01T10:02:00.000Z'});
 assert.equal(result.fills.length,1);
 assert.equal(result.fills[0].executionPriceMinorUnits,100n);
 assert.equal(result.fills[0].quantityUnits,4n);
 assert.equal(result.fills[0].notionalMinorUnits,400n);
 assert.equal(result.remainingBuyOrders[0].quantityUnits,6n);
 assert.equal(result.remainingSellOrders.length,0);
});
test('price-time priority allocates fills to the best and oldest buy order',()=>{
 const older=order('buy-old','buy','buyer-1',120,3,'2027-01-01T10:00:00.000Z');
 const newer=order('buy-new','buy','buyer-2',120,5,'2027-01-01T10:01:00.000Z');
 const sell=order('sell','sell','seller',110,4,'2027-01-01T09:00:00.000Z');
 const result=matchLimitOrders([newer,older],[sell],{asOf:'2027-01-02T00:00:00.000Z'});
 assert.deepEqual(result.fills.map(x=>[x.buyOrderId,x.quantityUnits]),[['buy-old',3n],['buy-new',1n]]);
 assert.equal(result.remainingBuyOrders[0].id,'buy-new');
 assert.equal(result.remainingBuyOrders[0].quantityUnits,4n);
});
test('non-crossing orders remain open without a fill',()=>{
 const result=matchLimitOrders([order('b','buy','buyer',90,2)],[order('s','sell','seller',100,2)],{asOf:'2027-01-02T00:00:00.000Z'});
 assert.equal(result.fills.length,0);
 assert.equal(result.remainingBuyOrders.length,1);
 assert.equal(result.remainingSellOrders.length,1);
});
test('self-trade prevention cancels the newer conflicting order',()=>{
 const buy=order('buy','buy','same-user',120,2,'2027-01-01T10:00:00.000Z');
 const sell=order('sell','sell','same-user',90,2,'2027-01-01T10:01:00.000Z');
 const result=matchLimitOrders([buy],[sell],{asOf:'2027-01-02T00:00:00.000Z'});
 assert.equal(result.fills.length,0);
 assert.equal(result.selfTradePreventions[0].cancelledOrderId,'sell');
 assert.equal(result.remainingBuyOrders[0].id,'buy');
 assert.equal(result.remainingSellOrders.length,0);
});
test('expired orders are excluded from matching and reported',()=>{
 const buy=order('expired','buy','buyer',120,2,'2027-01-01T10:00:00.000Z',{expiresAt:'2027-01-01T10:01:00.000Z'});
 const sell=order('live','sell','seller',100,2,'2027-01-01T10:00:00.000Z');
 const result=matchLimitOrders([buy],[sell],{asOf:'2027-01-01T10:01:00.000Z'});
 assert.deepEqual(result.expiredOrderIds,['expired']);
 assert.equal(result.fills.length,0);
});
test('matching rejects duplicate IDs, mixed markets and wrong-side arrays',()=>{
 assert.throws(()=>matchLimitOrders([order('same','buy','a',100,1)],[order('same','sell','b',90,1)],{asOf:'2027-01-02T00:00:00.000Z'}),/unique/);
 assert.throws(()=>matchLimitOrders([order('a','buy','a',100,1)],[createLimitOrder({id:'b',marketId:'OTHER',ownerId:'b',side:'sell',quoteCurrencyCode:'LUNA',limitPriceMinorUnits:90n,quantityUnits:1n,createdAt:'2027-01-01T10:00:00.000Z'})],{asOf:'2027-01-02T00:00:00.000Z'}),/different markets/);
 assert.throws(()=>matchLimitOrders([order('a','sell','a',100,1)],[],{asOf:'2027-01-02T00:00:00.000Z'}),/buy order/);
 assert.throws(()=>matchLimitOrders([],[order('b','buy','b',90,1)],{asOf:'2027-01-02T00:00:00.000Z'}),/sell order/);
});
test('matching rejects invalid timestamps and cross-currency batches',()=>{
 assert.throws(()=>matchLimitOrders([],[],{asOf:'bad'}),/valid timestamp/);
 assert.throws(()=>matchLimitOrders([order('future','buy','buyer',100,1,'2027-01-02T10:00:00.000Z')],[],{asOf:'2027-01-01T10:00:00.000Z'}),/before their creation time/);
 const usd=createLimitOrder({id:'usd',marketId:'PMIZ',ownerId:'u',side:'buy',quoteCurrencyCode:'USD',limitPriceMinorUnits:1n,quantityUnits:1n,createdAt:'2027-01-01T10:00:00.000Z'});
 const luna=order('luna','sell','v',1,1);
 assert.throws(()=>matchLimitOrders([usd],[luna],{asOf:'2027-01-02T00:00:00.000Z'}),/quote currencies/);
});

test('equal-time price priority is deterministic by order ID and matching never mutates inputs', () => {
  const first = order('a-buy', 'buy', 'buyer-a', 120, 5, '2027-01-01T10:00:00.000Z');
  const second = order('z-buy', 'buy', 'buyer-z', 120, 5, '2027-01-01T10:00:00.000Z');
  const sell = order('sell', 'sell', 'seller', 100, 7, '2027-01-01T09:00:00.000Z');
  const result = matchLimitOrders([second, first], [sell], { asOf: '2027-01-01T10:01:00.000Z' });
  assert.equal(result.fills[0].buyOrderId, 'a-buy');
  assert.equal(result.fills[0].quantityUnits, 5n);
  assert.equal(first.quantityUnits, 5n);
  assert.equal(second.quantityUnits, 5n);
  assert.equal(sell.quantityUnits, 7n);
  assert.equal(Object.isFrozen(result), true);
  assert.equal(Object.isFrozen(result.fills), true);
});

test('equal-time self-trade prevention uses the deterministic ID tie-breaker', () => {
  const buy = order('a-buy', 'buy', 'same-owner', 120, 2, '2027-01-01T10:00:00.000Z');
  const sell = order('z-sell', 'sell', 'same-owner', 90, 2, '2027-01-01T10:00:00.000Z');
  const result = matchLimitOrders([buy], [sell], { asOf: '2027-01-01T10:01:00.000Z' });
  assert.equal(result.fills.length, 0);
  assert.equal(result.selfTradePreventions[0].cancelledOrderId, 'z-sell');
  assert.equal(result.selfTradePreventions[0].olderOrderId, 'a-buy');
});
