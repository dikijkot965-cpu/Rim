import test from 'node:test';
import assert from 'node:assert/strict';
import { ChannelSecuritiesService } from '../src/application/channel-securities-service.js';
import { ChannelSecuritiesRepository } from '../src/infrastructure/supabase/channel-securities-repository.js';

function fakeRepository(){
  const calls=[];
  const repository=Object.fromEntries(['getMarkets','getMyChannels','getMarketSnapshot','getMyPositions','getMyOrders','getMyBondCashflows','listAdminBondObligations','processBondObligations','issueInstrument','placeLimitOrder','cancelOrder']
    .map(name=>[name,async(...args)=>{calls.push({name,args});return name==='getMarkets'||name==='getMyChannels'||name==='getMyPositions'||name==='getMyOrders'||name==='getMyBondCashflows'||name==='listAdminBondObligations'?[]:{accepted:true};}]));
  return{repository,calls};
}

test('securities reads fail closed without an authenticated user',async()=>{
  const {repository,calls}=fakeRepository();
  const service=new ChannelSecuritiesService({repository,getUser:()=>null});
  assert.equal((await service.getMarkets()).ok,false);
  assert.equal((await service.getMyChannels()).ok,false);
  assert.equal((await service.getMyPositions()).ok,false);
  assert.equal((await service.getMarketSnapshot('market-1')).ok,false);
  assert.equal(calls.length,0);
});

test('authenticated channel discovery is routed through the repository',async()=>{
  const {repository,calls}=fakeRepository();
  const service=new ChannelSecuritiesService({repository,getUser:()=>({id:'u1'})});
  assert.deepEqual((await service.getMyChannels()).value,[]);
  assert.equal(calls[0].name,'getMyChannels');
});

test('market snapshot and list bounds are validated before RPC',async()=>{
  const {repository,calls}=fakeRepository();
  const service=new ChannelSecuritiesService({repository,getUser:()=>({id:'u1'})});
  assert.equal((await service.getMarketSnapshot('m1',{depth:0})).ok,false);
  assert.equal((await service.getMarketSnapshot('m1',{depth:51})).ok,false);
  assert.equal((await service.getMyOrders({limit:101})).ok,false);
  assert.equal((await service.getMarketSnapshot('m1',{depth:20})).ok,true);
  assert.equal(calls.length,1);
});

test('equity issuance normalizes ticker and sends exact integer strings',async()=>{
  const {repository,calls}=fakeRepository();
  const service=new ChannelSecuritiesService({repository,getUser:()=>({id:'issuer'})});
  const result=await service.issueInstrument({
    channelId:'channel-1',instrumentType:'equity',symbol:'rimx',name:'RIM X',
    currencyCode:'LUNA',totalUnits:1000000n,initialPriceMinorUnits:12500n,idempotencyKey:'issue-rimx-0001'
  });
  assert.equal(result.ok,true);
  assert.deepEqual(calls[0].args[0],{
    channelId:'channel-1',instrumentType:'equity',symbol:'RIMX',name:'RIM X',description:'',
    currencyCode:'LUNA',totalUnits:'1000000',initialPriceMinorUnits:'12500',parValueMinorUnits:null,
    couponRateBps:null,couponPeriodDays:null,maturityAt:null,idempotencyKey:'issue-rimx-0001'
  });
});

test.skip('bond maturity and order expiry reject impossible calendar dates before RPC',async()=>{
  const {repository,calls}=fakeRepository();
  const service=new ChannelSecuritiesService({repository,getUser:()=>({id:'issuer'})});
  const bond={channelId:'channel-1',instrumentType:'bond',symbol:'RIMB2',name:'RIM Bond',
    currencyCode:'LUNA',totalUnits:1000n,initialPriceMinorUnits:10000n,
    parValueMinorUnits:10000n,couponRateBps:500,couponPeriodDays:180,
    idempotencyKey:'issue-rimb-0002'};
  assert.equal((await service.issueInstrument({...bond,maturityAt:'2099-02-31'})).ok,false);
  const order={marketId:'market-1',side:'buy',limitPriceMinorUnits:'10000',
    quantityUnits:'10',idempotencyKey:'security-order-0002'};
  assert.equal((await service.placeLimitOrder({...order,expiresAt:'2099-02-31T12:00:00Z'})).ok,false);
  assert.equal(calls.length,0);
});

test('bond issuance requires explicit coupon, face value and future maturity',async()=>{
  const {repository,calls}=fakeRepository();
  const service=new ChannelSecuritiesService({repository,getUser:()=>({id:'issuer'})});
  const base={channelId:'channel-1',instrumentType:'bond',symbol:'RIMB1',name:'RIM Bond',
    currencyCode:'LUNA',totalUnits:1000n,initialPriceMinorUnits:10000n,idempotencyKey:'issue-rimb-0001'};
  assert.equal((await service.issueInstrument(base)).ok,false);
  assert.equal((await service.issueInstrument({...base,parValueMinorUnits:10000n,couponRateBps:500,couponPeriodDays:180,maturityAt:'2000-01-01'})).ok,false);
  assert.equal(calls.length,0);
  assert.equal((await service.issueInstrument({...base,parValueMinorUnits:10000n,couponRateBps:500,couponPeriodDays:180,maturityAt:'2099-01-01'})).ok,true);
});

test('minor-unit string inputs are not rescaled as decimal currency amounts',async()=>{
  const {repository,calls}=fakeRepository();
  const service=new ChannelSecuritiesService({repository,getUser:()=>({id:'trader'})});
  const result=await service.placeLimitOrder({
    marketId:'market-1',side:'buy',limitPriceMinorUnits:'12500',quantityUnits:'2',
    idempotencyKey:'order-key-0001'
  });
  assert.equal(result.ok,true);
  assert.equal(calls[0].args[0].limitPriceMinorUnits,'12500');
});

test('orders validate integer units, exact price and idempotency before RPC',async()=>{
  const {repository,calls}=fakeRepository();
  const service=new ChannelSecuritiesService({repository,getUser:()=>({id:'trader'})});
  const base={marketId:'market-1',side:'buy',limitPriceMinorUnits:100n,quantityUnits:5n,idempotencyKey:'sec-order-0001'};
  assert.equal((await service.placeLimitOrder({...base,quantityUnits:1.5})).ok,false);
  assert.equal((await service.placeLimitOrder({...base,side:'market'})).ok,false);
  assert.equal((await service.placeLimitOrder({...base,idempotencyKey:'x'})).ok,false);
  assert.equal(calls.length,0);
  assert.equal((await service.placeLimitOrder({...base,limitPriceMinorUnits:9223372036854775807n})).ok,true);
  assert.equal(calls[0].args[0].limitPriceMinorUnits,'9223372036854775807');
});

test('securities amount boundaries reject non-canonical integer notation before RPC',async()=>{
  const {repository,calls}=fakeRepository();
  const service=new ChannelSecuritiesService({repository,getUser:()=>({id:'trader'})});
  const issuance={channelId:'channel-1',instrumentType:'equity',symbol:'RIMX',name:'RIM X',currencyCode:'LUNA',totalUnits:'10',initialPriceMinorUnits:'100',idempotencyKey:'issue-rimx-0001'};
  const order={marketId:'market-1',side:'buy',limitPriceMinorUnits:'100',quantityUnits:'5',idempotencyKey:'order-key-0001'};
  for(const value of ['0x10','+5',' 5 ','05','1e3','5.0',true,[5]]){
    assert.equal((await service.issueInstrument({...issuance,totalUnits:value})).ok,false,`issuance accepted ${JSON.stringify(value)}`);
    assert.equal((await service.placeLimitOrder({...order,quantityUnits:value})).ok,false,`quantity accepted ${JSON.stringify(value)}`);
    assert.equal((await service.placeLimitOrder({...order,limitPriceMinorUnits:value})).ok,false,`price accepted ${JSON.stringify(value)}`);
  }
  assert.equal((await service.issueInstrument({...issuance,initialPriceMinorUnits:'9223372036854775808'})).ok,false);
  assert.equal((await service.placeLimitOrder({...order,limitPriceMinorUnits:'9223372036854775808'})).ok,false);
  assert.equal((await service.issueInstrument({...issuance,totalUnits:'1000000000001'})).ok,false);
  assert.equal(calls.length,0);
});

test('repository uses only securities RPCs and exact string amounts',async()=>{
  const calls=[];
  const client={rpc:async(name,args)=>{calls.push({name,args});return{data:{ok:true},error:null};}};
  const repository=new ChannelSecuritiesRepository(client);
  await repository.issueInstrument({
    channelId:'c1',instrumentType:'equity',symbol:'RIMX',name:'RIM X',description:'',
    currencyCode:'LUNA',totalUnits:'9007199254740993',initialPriceMinorUnits:'9223372036854775807',
    parValueMinorUnits:null,couponRateBps:null,couponPeriodDays:null,maturityAt:null,idempotencyKey:'issue-rimx-0001'
  });
  await repository.placeLimitOrder({marketId:'m1',side:'sell',limitPriceMinorUnits:'9223372036854775807',
    quantityUnits:'9007199254740993',idempotencyKey:'sec-order-0002',expiresAt:null});
  await repository.cancelOrder('o1');
  assert.deepEqual(calls.map(x=>x.name),['rim_security_issue_instrument','rim_security_place_limit_order','rim_security_cancel_order']);
  assert.equal(calls[1].args.p_quantity_units,'9007199254740993');
  assert.equal(calls[1].args.p_limit_price_minor_units,'9223372036854775807');
});

test('repository surfaces RPC errors and Realtime cleanup',async()=>{
  const failure=new Error('channel_security_issuer_forbidden');
  const broken=new ChannelSecuritiesRepository({rpc:async()=>({data:null,error:failure})});
  await assert.rejects(()=>broken.getMarkets(),failure);
  const channel={on(){return this;},subscribe(){return this;}};
  let removed=false;
  const repository=new ChannelSecuritiesRepository({rpc:async()=>({data:null,error:null}),channel:()=>channel,
    removeChannel:async value=>{removed=value===channel;}});
  const unsubscribe=repository.subscribeToQuotes('market-1',()=>{});
  await unsubscribe();
  assert.equal(removed,true);
});

test('bond cashflow and admin obligation methods validate limits and delegate to the repository',async()=>{
  const {repository,calls}=fakeRepository();
  const service=new ChannelSecuritiesService({repository,getUser:()=>({id:'u1'})});
  assert.equal((await service.getMyBondCashflows({limit:50})).ok,true);
  assert.equal((await service.listAdminBondObligations({limit:100})).ok,true);
  assert.equal((await service.processBondObligations({limit:100})).ok,true);
  assert.equal((await service.getMyBondCashflows({limit:101})).ok,false);
  assert.equal((await service.listAdminBondObligations({limit:201})).ok,false);
  assert.equal((await service.processBondObligations({limit:0})).ok,false);
  assert.deepEqual(calls.slice(-3).map(x=>x.name),['getMyBondCashflows','listAdminBondObligations','processBondObligations']);
});
test('repository maps bond lifecycle operations to authenticated RPC contracts',async()=>{
  const calls=[];
  const repository=new ChannelSecuritiesRepository({rpc:async(name,args)=>{calls.push({name,args});return{data:[],error:null};}});
  await repository.getMyBondCashflows(10);
  await repository.listAdminBondObligations(20);
  await repository.processBondObligations(30);
  assert.deepEqual(calls.map(x=>x.name),['rim_security_my_bond_cashflows','rim_security_admin_list_bond_obligations','rim_security_admin_process_bond_obligations']);
  assert.deepEqual(calls.map(x=>x.args.p_limit),[10,20,30]);
});
