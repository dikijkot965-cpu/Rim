import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createUsernameListing, assertUsernameCanBeIssued, assertUsernamePurchaseAllowed
} from '../src/domain/username-marketplace.js';

const base = {
  username:'@RIM_Channel', sellerUserId:'seller-1', assetType:'channel_handle',
  assetId:'channel-1', assetOwnerUserId:'seller-1', ownershipVerified:true,
  priceMinorUnits:'50000', currencyCode:'LUNA'
};

test('linked channel and account handles require verified seller control', () => {
  assert.equal(createUsernameListing(base).username,'rim_channel');
  assert.throws(()=>createUsernameListing({...base,ownershipVerified:false}),/verified/i);
  assert.throws(()=>createUsernameListing({...base,assetOwnerUserId:'someone-else'}),/control/i);
});

test('platform can list an unoccupied vanity handle without binding it first', () => {
  const item = createUsernameListing({
    username:'@RIM_Reserve',sellerUserId:'platform-1',assetType:'platform_reserve',
    platformAdmin:true,occupied:false,priceMinorUnits:'1000',currencyCode:'LUNA'
  });
  assert.equal(item.assetId,null);
  assert.throws(()=>createUsernameListing({
    username:'@TakenName',sellerUserId:'platform-1',assetType:'platform_reserve',
    platformAdmin:true,occupied:true,priceMinorUnits:'1000',currencyCode:'LUNA'
  }),/occupied/i);
});

test('owner issuance never overrides occupied or policy-reserved handles', () => {
  assert.equal(assertUsernameCanBeIssued('@RIM_New',{platformAdmin:true,occupied:false}),'rim_new');
  assert.throws(()=>assertUsernameCanBeIssued('@USA',{platformAdmin:true,occupied:true}),/occupied/i);
  assert.throws(()=>assertUsernameCanBeIssued('@RIM_New',{platformAdmin:false,occupied:false}),/administrator/i);
  assert.throws(()=>assertUsernameCanBeIssued('@RIM_New',{platformAdmin:true}),/availability must be verified/i);
});

test('purchase transfers only the handle assignment and blocks seller self-purchase', () => {
  assert.deepEqual(assertUsernamePurchaseAllowed(
    {status:'active',username:'rim_channel',sellerUserId:'seller-1'},
    {buyerUserId:'buyer-1',occupied:false}
  ),{username:'rim_channel',buyerUserId:'buyer-1'});
  assert.throws(()=>assertUsernamePurchaseAllowed(
    {status:'active',username:'rim_channel',sellerUserId:'seller-1'},
    {buyerUserId:'seller-1',occupied:false}
  ),/own listing/i);
  assert.throws(()=>assertUsernamePurchaseAllowed(
    {status:'active',username:'rim_channel',sellerUserId:'seller-1'},
    {buyerUserId:'buyer-1'}
  ),/occupancy is unknown/i);
});
