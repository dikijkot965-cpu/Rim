import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createChannelSecurity, calculateBondCoupon, calculateEquityMarketValue,
  calculateOwnershipBasisPoints, assertChannelSecurityTradable
} from '../src/domain/channel-securities.js';

const equity = () => createChannelSecurity({
  type:'equity', channelId:'channel-1', issuerUserId:'issuer-1', code:'RIMCH001',
  name:'RIM Technology Channel', totalUnits:'1000000', quoteCurrencyCode:'LUNA',
  initialPriceMinorUnits:'2500'
});

test('equity instruments normalize and preserve exact integer units', () => {
  const item = equity();
  assert.equal(item.totalUnits,1000000n);
  assert.equal(item.initialPriceMinorUnits,2500n);
  assert.equal(calculateEquityMarketValue({priceMinorUnits:2500n,outstandingUnits:1000000n}),2500000000n);
  assert.equal(calculateOwnershipBasisPoints({ownedUnits:125000n,totalUnits:1000000n}),1250n);
  assert.equal(Object.isFrozen(item),true);
});

test('bond coupons use exact integer arithmetic and half-even rounding', () => {
  assert.equal(calculateBondCoupon({
    faceValueMinorUnits:100000n,units:10n,couponRateBasisPoints:800,paymentsPerYear:2
  }).amountMinorUnits,40000n);
  assert.equal(calculateBondCoupon({
    faceValueMinorUnits:1n,units:1n,couponRateBasisPoints:5000,paymentsPerYear:2
  }).amountMinorUnits,0n);
  assert.throws(()=>calculateBondCoupon({
    faceValueMinorUnits:100n,units:1n,couponRateBasisPoints:100,paymentsPerYear:3
  }),/frequency/i);
});

test('bond definitions require a valid maturity and supported coupon schedule', () => {
  assert.throws(()=>createChannelSecurity({
    type:'bond',channelId:'c1',issuerUserId:'u1',code:'RIMBD001',name:'Channel Bond',
    totalUnits:'100',quoteCurrencyCode:'LUNA',faceValueMinorUnits:'1000',
    couponRateBasisPoints:500,paymentsPerYear:4,issuedAt:'2026-01-01T00:00:00Z',
    maturesAt:'2025-01-01T00:00:00Z'
  }),/Maturity/);
});

test('trading fails closed when channel, issuer or market is unavailable', () => {
  const item = equity();
  assert.throws(()=>assertChannelSecurityTradable(item,{channelActive:true,issuerVerified:true,marketActive:true}),/not active/i);
  const active = Object.freeze({...item,status:'active'});
  assert.equal(assertChannelSecurityTradable(active,{channelActive:true,issuerVerified:true,marketActive:true}),true);
  assert.throws(()=>assertChannelSecurityTradable(active,{channelActive:false,issuerVerified:true,marketActive:true}),/channel/i);
});
