import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const surface=await readFile(new URL('../src/composition/financial-surface.js',import.meta.url),'utf8');
const repository=await readFile(new URL('../src/infrastructure/supabase/marketplace-repository.js',import.meta.url),'utf8');
const navigation=await readFile(new URL('../src/application/navigation-pages-controller.ts',import.meta.url),'utf8');

test('catalogue exposes product detail, images, characteristics and reviews',()=>{
 for(const token of ['data-market-details','data-market-product-details','rim-market-detail-gallery','rim-market-attributes','listProductReviews','data-market-detail-close']) assert.ok(surface.includes(token),'missing '+token);
});
test('seller workspace exposes dashboard and owner-scoped inventory controls',()=>{
 for(const token of ['data-market-seller-dashboard','renderMarketplaceSellerDashboard','data-market-seller-products','data-market-stock','updateStock','getSellerDashboard']) assert.ok(surface.includes(token),'missing '+token);
});
test('completed buyer orders expose review submission only when no review exists',()=>{
 assert.match(surface,/order\.status==='completed'/);
 assert.match(surface,/order\.review_id/);
 assert.match(surface,/data-market-review/);
 assert.match(surface,/marketplaceService\.createReview/);
});
test('marketplace client remains RPC-only',()=>{
 assert.match(repository,/client\.rpc\(name,\s*args\)/);
 assert.doesNotMatch(repository,/\.from\s*\(/);
});

test('seller shipment form collects tracking details and clearly labels unverified carrier status',()=>{
 assert.match(surface,/data-market-ship-form/);
 assert.match(surface,/trackingNumber/);
 assert.match(surface,/Статус доставки не подтверждён перевозчиком/);
 assert.match(surface,/rel=\"noopener noreferrer\"/);
});
test('product detail requests cannot overwrite a newer selection after navigation',()=>{
 assert.match(surface,/marketplaceProductDetailsRequestId/);
 assert.match(surface,/requestId!==marketplaceProductDetailsRequestId/);
});

test('Tools exposes a direct RIM Market entry point',()=>{
 assert.match(surface,/rimOpenMarket = \(\) => open\('marketplace'\)/);
 assert.match(navigation,/action: 'rimOpenMarket'/);
});
