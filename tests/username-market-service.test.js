import test from 'node:test';
import assert from 'node:assert/strict';
import { UsernameMarketService } from '../src/application/username-market-service.js';
import { UsernameMarketRepository } from '../src/infrastructure/supabase/username-market-repository.js';

const USER={id:'00000000-0000-4000-8000-000000000001'};
const fakeRepository=()=>{
 const calls=[];
 const repository={};
 for(const name of ['listListings','listMyListings','canAdmin','createListing','adminListUnclaimed','buy','cancelListing']){
  repository[name]=async(...args)=>{calls.push({name,args});return name==='canAdmin'?true:{accepted:true};};
 }
 return{repository,calls};
};

test('username market service validates handles, prices, limits and authentication',async()=>{
 const {repository,calls}=fakeRepository();
 const service=new UsernameMarketService({repository,getUser:()=>USER});
 assert.equal((await service.listListings({query:'@usa',currencyCode:'USR2',limit:20})).ok,true);
 assert.equal((await service.listMyListings({limit:50})).ok,true);
 assert.equal((await service.createListing({handle:'@current_01',replacementHandle:'new_name_01',priceMinorUnits:1000,currencyCode:'USR2'})).ok,true);
 assert.equal((await service.adminListUnclaimed({handle:'usa_01',priceMinorUnits:500,currencyCode:'USR2'})).ok,true);
 assert.equal((await service.buy({listingId:'00000000-0000-4000-8000-000000000099',idempotencyKey:'username-buy-0001'})).ok,true);
 assert.equal((await service.cancelListing('00000000-0000-4000-8000-000000000099')).ok,true);
 assert.equal((await service.listListings({query:'x'.repeat(25)})).ok,false);
 assert.equal((await service.listListings({limit:101})).ok,false);
 assert.equal((await service.createListing({handle:'bad-handle!',replacementHandle:'new_name_01',priceMinorUnits:1000,currencyCode:'USR2'})).ok,false);
 assert.equal((await service.createListing({handle:'current_01',replacementHandle:'current_01',priceMinorUnits:1000,currencyCode:'USR2'})).ok,false);
 assert.equal((await service.createListing({handle:'current_01',replacementHandle:'new_name_01',priceMinorUnits:0,currencyCode:'USR2'})).ok,false);
 assert.equal(calls.length,6);
 const unauthenticated=new UsernameMarketService({repository,getUser:()=>null});
 assert.equal((await unauthenticated.listListings()).ok,false);
});
test('username market repository maps listing, admin and purchase operations to RPC contracts',async()=>{
 const calls=[];
 const client={rpc:async(name,args)=>{calls.push({name,args});return{data:name==='rim_username_market_can_admin'?true:[],error:null};}};
 const repository=new UsernameMarketRepository(client);
 await repository.listListings({query:'usa',currencyCode:'USR2',limit:20});
 await repository.listMyListings(10);
 assert.equal(await repository.canAdmin(),true);
 await repository.createListing({handle:'current_01',replacementHandle:'new_name_01',priceMinorUnits:'1000',currencyCode:'USR2'});
 await repository.adminListUnclaimed({handle:'usa_01',priceMinorUnits:'500',currencyCode:'USR2'});
 await repository.buy({listingId:'00000000-0000-4000-8000-000000000099',idempotencyKey:'username-buy-0001'});
 await repository.cancelListing('00000000-0000-4000-8000-000000000099');
 assert.deepEqual(calls.map(x=>x.name),[
  'rim_username_market_listings','rim_username_market_my_listings','rim_username_market_can_admin',
  'rim_username_market_create_listing','rim_username_market_admin_list_unclaimed',
  'rim_username_market_buy','rim_username_market_cancel_listing'
 ]);
 assert.equal(calls[0].args.p_query,'usa');
 assert.equal(calls[3].args.p_replacement_handle,'new_name_01');
 assert.equal(calls[5].args.p_idempotency_key,'username-buy-0001');
});
