import test from 'node:test';
import assert from 'node:assert/strict';
import {
  validateProductDraft, assertReviewEligible, assertRinProductEligible, RIN_MARKET_PERMISSIONS
} from '../src/domain/marketplace-product.js';

const draft = () => validateProductDraft({
  sellerId:'seller-1',name:'Wireless Keyboard',description:'Compact wireless keyboard with USB receiver.',
  category:'electronics',priceMinorUnits:'59900',currencyCode:'LUNA',
  images:['https://cdn.example.com/keyboard.webp'],
  attributes:{brand:'RIM',layout:'US',wireless:true},
  company:{legalName:'RIM Retail LLC',registrationId:'REG-12345'}
});

test('product drafts validate normalized structured catalogue data', () => {
  const item = draft();
  assert.equal(item.priceMinorUnits,59900n);
  assert.equal(item.attributes.wireless,'true');
  assert.equal(item.company.registrationId,'REG-12345');
  assert.equal(item.status,'draft');
});

test('product drafts reject unsafe image URLs and unapproved categories', () => {
  assert.throws(()=>validateProductDraft({
    sellerId:'s1',name:'Product',description:'A sufficiently long description.',
    category:'restricted',priceMinorUnits:'100',currencyCode:'LUNA',images:['javascript:alert(1)']
  }));
  assert.throws(()=>validateProductDraft({
    sellerId:'s1',name:'Product',description:'A sufficiently long description.',
    category:'electronics',priceMinorUnits:'100',currencyCode:'LUNA',images:['http://cdn.example.com/a.jpg']
  }),/HTTPS/);
});

test('only the buyer of a completed order may review its product', () => {
  assert.equal(assertReviewEligible({
    orderStatus:'completed',orderBuyerId:'u1',reviewerUserId:'u1',
    orderProductId:'p1',productId:'p1'
  }),true);
  assert.throws(()=>assertReviewEligible({
    orderStatus:'pending',orderBuyerId:'u1',reviewerUserId:'u1',
    orderProductId:'p1',productId:'p1'
  }),/completed/i);
});

test('RIN enforces age eligibility and preserves exact minor-unit product prices',()=>{
  const item=draft();
  assert.equal(item.priceMinorUnits,59900n);
  assert.throws(()=>assertRinProductEligible({status:'active',ageRestriction:18},{userAge:16,ageVerified:false}),/unavailable to minors/i);
  assert.throws(()=>assertRinProductEligible({status:'active',ageRestriction:18},{userAge:18,ageVerified:false}),/verified age/i);
  assert.throws(()=>assertRinProductEligible({status:'active',ageRestriction:18},{userAge:'unknown',ageVerified:true}),/verified age/i);
  assert.equal(assertRinProductEligible({status:'active',ageRestriction:18},{userAge:18,ageVerified:true}),true);
  assert.equal(assertRinProductEligible({status:'active',ageRestriction:0},{userAge:16,ageVerified:false}),true);
  assert.throws(()=>assertRinProductEligible({status:'draft',ageRestriction:0},{userAge:16}),/moderated active/i);
});

test('RIN can discover and recommend products but cannot silently submit orders', () => {
  assert.equal(RIN_MARKET_PERMISSIONS.searchProducts,true);
  assert.equal(RIN_MARKET_PERMISSIONS.recommendProducts,true);
  assert.equal(RIN_MARKET_PERMISSIONS.submitOrder,false);
  assert.equal(RIN_MARKET_PERMISSIONS.purchaseRequiresExplicitUserConfirmation,true);
});


test('product prices must be canonical integer minor units', () => {
  const base = {
    sellerId: 'seller-1',
    name: 'Wireless Keyboard',
    description: 'Compact wireless keyboard with USB receiver.',
    category: 'electronics',
    currencyCode: 'LUNA',
    images: ['https://cdn.example.com/keyboard.webp']
  };
  for (const priceMinorUnits of [true, '01', '+1', '1.0', Number.MAX_SAFE_INTEGER + 1]) {
    assert.throws(
      () => validateProductDraft({ ...base, priceMinorUnits }),
      /integer minor units/
    );
  }
});
