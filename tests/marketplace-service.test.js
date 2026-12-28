import test from 'node:test';
import assert from 'node:assert/strict';
import { MarketplaceService } from '../src/application/marketplace-service.js';
import { MarketplaceRepository } from '../src/infrastructure/supabase/marketplace-repository.js';

const makeService=(overrides={})=>{const calls=[];const repository=new Proxy({}, {get:(_,name)=>(...args)=>{calls.push([name,...args]);return Promise.resolve({ok:true});}});return{service:new MarketplaceService({repository,getUser:()=>({id:'user-1'}),...overrides}),calls};};

test('marketplace service requires authentication',async()=>{const {service}=makeService({getUser:()=>null});const result=await service.listProducts();assert.equal(result.ok,false);assert.match(result.error.message,/Authentication/);});
test('product drafts validate category, integer minor units, images and attributes',async()=>{const {service,calls}=makeService();const result=await service.createProduct({category:'books',name:'A useful book',description:'A sufficiently detailed product description',currencyCode:'RUB-RIM',priceMinorUnits:'1250',stockQuantity:4,images:['https://cdn.example.test/book.png'],attributes:{pages:240}});assert.equal(result.ok,true,result.error?.message);assert.equal(calls[0][0],'createProduct');assert.equal(calls[0][1].priceMinorUnits,'1250');assert.equal(calls[0][1].attributes.pages,'240');});
test('product prices require canonical decimal minor-unit strings and attributes reject prototype keys',async()=>{
 const {service,calls}=makeService();
 const base={category:'books',name:'A useful book',description:'A sufficiently detailed product description',currencyCode:'RUB-RIM',stockQuantity:4,images:['https://cdn.example.test/book.png']};
 for(const priceMinorUnits of ['0x10','+100',' 100 ','01','10.5',Number.MAX_SAFE_INTEGER+1]){
  assert.equal((await service.createProduct({...base,priceMinorUnits})).ok,false,String(priceMinorUnits));
 }
 assert.equal((await service.createProduct({...base,priceMinorUnits:'1250',attributes:JSON.parse('{"__proto__":"polluted"}')})).ok,false);
 assert.equal(calls.length,0);
});
test('product draft rejects floating point prices and unsafe image URLs',async()=>{const {service}=makeService();const base={category:'books',name:'A useful book',description:'A sufficiently detailed product description',currencyCode:'RUB-RIM',stockQuantity:4,images:['https://cdn.example.test/book.png']};assert.equal((await service.createProduct({...base,priceMinorUnits:12.5})).ok,false);assert.equal((await service.createProduct({...base,priceMinorUnits:1250,images:['javascript:alert(1)']})).ok,false);});
test('catalogue pagination and category are bounded',async()=>{const {service}=makeService();assert.equal((await service.listProducts({limit:101})).ok,false);assert.equal((await service.listProducts({category:'weapons'})).ok,false);});
test('orders require a stable idempotency key and bounded quantity',async()=>{const {service}=makeService();assert.equal((await service.placeOrder({productId:'product-1',quantity:1,idempotencyKey:'short'})).ok,false);assert.equal((await service.placeOrder({productId:'product-1',quantity:0,idempotencyKey:'market-order-0001'})).ok,false);});
test('review rating and order identity are validated before RPC',async()=>{const {service,calls}=makeService();assert.equal((await service.createReview({orderId:'order-1',rating:6})).ok,false);assert.equal(calls.length,0);});
test('repository uses only named marketplace RPCs and never table writes',async()=>{const calls=[];const repo=new MarketplaceRepository({rpc:async(name,args)=>{calls.push([name,args]);return{data:true,error:null};}});await repo.placeOrder({productId:'p1',quantity:2,idempotencyKey:'market-order-0001'});assert.deepEqual(calls[0],['rim_market_place_order',{p_product_id:'p1',p_quantity:2,p_idempotency_key:'market-order-0001'}]);assert.equal(typeof repo.from,'undefined');});
test('administrator moderation methods validate IDs, statuses and bounds',async()=>{const {service,calls}=makeService();assert.equal((await service.reviewSeller({sellerId:'seller-1',status:'pending'})).ok,false);assert.equal((await service.moderateProduct({productId:'product-1',status:'active',note:'ok'})).ok,true);assert.equal(calls[0][0],'moderateProduct');});
test('moderation repository calls the server-authorized queue and decision RPCs',async()=>{const calls=[];const repo=new MarketplaceRepository({rpc:async(name,args)=>{calls.push([name,args]);return{data:[],error:null};}});await repo.listPendingSellers(20);await repo.listPendingProducts(30);await repo.reviewSeller({sellerId:'s1',status:'active'});assert.deepEqual(calls.map(x=>x[0]),['rim_market_admin_list_pending_sellers','rim_market_admin_list_pending_products','rim_market_admin_review_seller']);});
test('marketplace product input rejects credential-bearing HTTPS images and oversized characteristics',async()=>{
  const {service}=makeService();
  const base={category:'books',name:'A useful book',description:'A sufficiently detailed product description',currencyCode:'RUB-RIM',priceMinorUnits:'1250',stockQuantity:4,attributes:{},images:['https://cdn.example.test/book.png']};
  assert.equal((await service.createProduct({...base,images:['https://user:pass@cdn.example.test/book.png']})).ok,false);
  const many=Object.fromEntries(Array.from({length:41},(_,index)=>['field'+index,'value']));
  assert.equal((await service.createProduct({...base,attributes:many})).ok,false);
});

test('shipment metadata validates carrier, tracking number and safe HTTPS URL',async()=>{
 const {service,calls}=makeService();
 assert.equal((await service.shipOrder({orderId:'order-1',carrier:'RIM Delivery',trackingNumber:'TRACK-0001',trackingUrl:'https://track.example.test/1'})).ok,true);
 assert.equal((await service.shipOrder({orderId:'order-1',carrier:'x',trackingNumber:'TRACK-0001'})).ok,false);
 assert.equal((await service.shipOrder({orderId:'order-1',carrier:'RIM Delivery',trackingNumber:'x'})).ok,false);
 assert.equal((await service.shipOrder({orderId:'order-1',carrier:'RIM Delivery',trackingNumber:'TRACK-0001',trackingUrl:'http://track.example.test/1'})).ok,false);
 assert.equal((await service.shipOrder({orderId:'order-1',carrier:'RIM Delivery',trackingNumber:'TRACK-0001',trackingUrl:'https://user:pass@track.example.test/1'})).ok,false);
 assert.deepEqual(calls.map(x=>x[0]),['shipOrder']);
});
test('escrow and dispute service validates inputs before RPC',async()=>{
 const {service,calls}=makeService();
 assert.equal((await service.cancelOrder('order-1')).ok,true);
 assert.equal((await service.openDispute({orderId:'order-1',reasonCode:'invalid',details:'This is a sufficiently long reason'})).ok,false);
 assert.equal((await service.openDispute({orderId:'order-1',reasonCode:'not_received',details:'The package has not arrived'})).ok,true);
 assert.equal((await service.respondToDispute({disputeId:'dispute-1',response:'ok'})).ok,false);
 assert.equal((await service.respondToDispute({disputeId:'dispute-1',response:'Seller response with context'})).ok,true);
 assert.equal((await service.resolveDispute({disputeId:'dispute-1',decision:'pay_admin',note:'invalid'})).ok,false);
 assert.equal((await service.resolveDispute({disputeId:'dispute-1',decision:'refund_buyer',note:'Evidence supports buyer refund'})).ok,true);
 assert.deepEqual(calls.map(x=>x[0]),['cancelOrder','openDispute','respondToDispute','resolveDispute']);
});

test('seller inventory and dashboard methods validate identity and pagination',async()=>{
 const {service,calls}=makeService();
 assert.equal((await service.listSellerProducts({limit:101})).ok,false);
 assert.equal((await service.updateStock({productId:'product-1',stockQuantity:-1})).ok,false);
 assert.equal((await service.updateStock({productId:'product-1',stockQuantity:5})).ok,true);
 assert.equal((await service.getSellerDashboard()).ok,true);
 assert.deepEqual(calls.map(x=>x[0]),['updateStock','getSellerDashboard']);
});
test('product review feed validates product identity and bounded pagination',async()=>{
 const {service,calls}=makeService();
 assert.equal((await service.listProductReviews({productId:'product-1',limit:51})).ok,false);
 assert.equal((await service.listProductReviews({productId:'product-1',limit:20,offset:0})).ok,true);
 assert.deepEqual(calls[0],['listProductReviews',{productId:'product-1',limit:20,offset:0}]);
});

test('seller and review repository adapters map to exact RPC contracts',async()=>{
 const calls=[];const repo=new MarketplaceRepository({rpc:async(name,args)=>{calls.push([name,args]);return{data:[],error:null};}});
 await repo.listProductReviews({productId:'p1',limit:10,offset:20});
 await repo.shipOrder({orderId:'o1',carrier:'RIM Delivery',trackingNumber:'TRACK-0001',trackingUrl:'https://track.example.test/1'});
 await repo.listSellerProducts(25);
 await repo.updateStock({productId:'p1',stockQuantity:9});
 await repo.getSellerDashboard();
 assert.deepEqual(calls,[
  ['rim_market_product_reviews',{p_product_id:'p1',p_limit:10,p_offset:20}],
  ['rim_market_seller_ship_order_with_tracking',{p_order_id:'o1',p_carrier:'RIM Delivery',p_tracking_number:'TRACK-0001',p_tracking_url:'https://track.example.test/1'}],
  ['rim_market_seller_list_products',{p_limit:25}],
  ['rim_market_seller_update_stock',{p_product_id:'p1',p_stock_quantity:9}],
  ['rim_market_seller_dashboard',{}]
 ]);
});
