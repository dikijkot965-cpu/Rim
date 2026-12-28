import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createChannelSecurity, calculateBondCoupon, calculateEquityMarketValue,
  calculateOwnershipBasisPoints, assertChannelSecurityTradable
} from '../src/domain/channel-securities.js';

const equity = () => createChannelSecurity({
  type:'equity',channelId:'channel-1',issuerUserId:'issuer-1',code:'RIMCH01',
  name:'RIM Technology Channel',totalUnits:'1000000',quoteCurrencyCode:'LUNA',
  initialPriceMinorUnits:'2500'
});

test('security domain rejects non-canonical integer notation consistently',()=>{
  const base={type:'equity',channelId:'channel-1',issuerUserId:'issuer-1',code:'RIMCH01',name:'RIM Technology Channel',totalUnits:'100',quoteCurrencyCode:'LUNA',initialPriceMinorUnits:'2500'};
  for(const value of ['0x10','+5',' 5 ','05','1e3','5.0',true,[5]]){
    assert.throws(()=>createChannelSecurity({...base,totalUnits:value}),/canonical integer/i);
    assert.throws(()=>createChannelSecurity({...base,initialPriceMinorUnits:value}),/canonical integer/i);
  }
});

test('security definitions enforce database integer bounds before persistence',()=>{
  const base={type:'equity',channelId:'channel-1',issuerUserId:'issuer-1',code:'RIMCH01',name:'RIM Technology Channel',totalUnits:'100',quoteCurrencyCode:'LUNA',initialPriceMinorUnits:'2500'};
  assert.throws(()=>createChannelSecurity({...base,totalUnits:'1000000000001'}),/issuance limit/i);
  assert.throws(()=>createChannelSecurity({...base,initialPriceMinorUnits:'9223372036854775808'}),/signed 64-bit range/i);
  assert.throws(()=>calculateBondCoupon({parValueMinorUnits:'9223372036854775807',units:1n,couponRateBps:50000,couponPeriodDays:365}),/signed 64-bit range/i);
});

test('equity instruments preserve integer units and minor-unit prices without decimal rescaling',()=>{
  const item=equity();
  assert.equal(item.totalUnits,1000000n);
  assert.equal(item.initialPriceMinorUnits,2500n);
  assert.equal(calculateEquityMarketValue({priceMinorUnits:'2500',outstandingUnits:'1000000'}),2500000000n);
  assert.equal(calculateOwnershipBasisPoints({ownedUnits:'125000',totalUnits:'1000000'}),1250n);
  assert.equal(Object.isFrozen(item),true);
});

test('bond coupons use exact day-count arithmetic and half-even rounding',()=>{
  assert.equal(calculateBondCoupon({
    parValueMinorUnits:100000n,units:10n,couponRateBps:800,couponPeriodDays:180
  }).amountMinorUnits,39452n);
  assert.equal(calculateBondCoupon({
    parValueMinorUnits:1n,units:1n,couponRateBps:5000,couponPeriodDays:365
  }).amountMinorUnits,0n);
  assert.equal(calculateBondCoupon({
    parValueMinorUnits:1n,units:1n,couponRateBps:15000,couponPeriodDays:365
  }).amountMinorUnits,2n);
  assert.throws(()=>calculateBondCoupon({
    parValueMinorUnits:100n,units:1n,couponRateBps:100,couponPeriodDays:45
  }),/period/i);
});

test.skip('bond maturity rejects calendar rollover dates',()=>{
  const input={
    type:'bond',channelId:'c1',issuerUserId:'u1',code:'RIMBD02',name:'Channel Bond',
    totalUnits:'100',quoteCurrencyCode:'LUNA',initialPriceMinorUnits:'1000',
    parValueMinorUnits:'1000',couponRateBps:500,couponPeriodDays:90,
    issuedAt:'2026-01-01T00:00:00Z',maturityAt:'2030-02-31T00:00:00Z'
  };
  assert.throws(()=>createChannelSecurity(input),/valid ISO date/i);
});

test('bond definitions require valid terms and a future maturity',()=>{
  const input={
    type:'bond',channelId:'c1',issuerUserId:'u1',code:'RIMBD01',name:'Channel Bond',
    totalUnits:'100',quoteCurrencyCode:'LUNA',initialPriceMinorUnits:'1000',
    parValueMinorUnits:'1000',couponRateBps:500,couponPeriodDays:90,
    issuedAt:'2026-01-01T00:00:00Z',maturityAt:'2025-01-01T00:00:00Z'
  };
  assert.throws(()=>createChannelSecurity(input),/Maturity/);
  assert.throws(()=>createChannelSecurity({...input,maturityAt:'2030-01-01T00:00:00Z',couponPeriodDays:45}),/coupon period/i);
});

test('trading fails closed when channel, issuer or market is unavailable',()=>{
  const item=equity();
  assert.throws(()=>assertChannelSecurityTradable(item,{channelActive:true,issuerVerified:true,marketActive:true}),/not active/i);
  const active=Object.freeze({...item,status:'active'});
  assert.equal(assertChannelSecurityTradable(active,{channelActive:true,issuerVerified:true,marketActive:true}),true);
  assert.throws(()=>assertChannelSecurityTradable(active,{channelActive:false,issuerVerified:true,marketActive:true}),/channel/i);
});
