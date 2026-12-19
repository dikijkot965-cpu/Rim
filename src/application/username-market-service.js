import { normalizeCurrencyCode } from '../domain/money.js';

const capture=async fn=>{try{return{ok:true,value:await fn()};}catch(error){return{ok:false,error:error instanceof Error?error:new Error(String(error))};}};
const HANDLE=/^[a-z0-9_]{3,24}$/;
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const IDEMPOTENCY=/^[A-Za-z0-9._:-]{8,160}$/;
const handle=(value,label)=>{const s=String(value??'').trim().replace(/^@/,'').toLowerCase();if(!HANDLE.test(s))throw new TypeError(label+' must be 3–24 lowercase letters, digits or underscores.');return s;};
const positiveMinor=value=>{let n;try{if(typeof value==='number'&&!Number.isSafeInteger(value))throw new TypeError();n=BigInt(value);}catch{throw new TypeError('Price must be integer minor units.');}if(n<=0n||n>9223372036854775807n)throw new RangeError('Price is outside the supported range.');return n.toString();};
const id=value=>{const s=String(value??'').trim();if(!UUID.test(s))throw new TypeError('Listing ID must be a UUID.');return s;};
const key=value=>{const s=String(value??'').trim();if(!IDEMPOTENCY.test(s))throw new TypeError('Idempotency key must contain 8–160 safe characters.');return s;};

export class UsernameMarketService{
 constructor({repository,getUser}={}){if(!repository)throw new TypeError('Username market repository is required.');this.repository=repository;this.getUser=getUser||(()=>null);}
 requireUser(){const user=this.getUser?.();if(!user?.id)throw new Error('Authentication is required.');return String(user.id);}
 listListings({query='',currencyCode=null,limit=50}={}){return capture(async()=>{this.requireUser();if(!Number.isInteger(limit)||limit<1||limit>100)throw new RangeError('Listing limit must be between 1 and 100.');const q=String(query??'').trim().replace(/^@/,'').toLowerCase();if(q.length>24)throw new RangeError('Username search is too long.');return this.repository.listListings({query:q||null,currencyCode:currencyCode?normalizeCurrencyCode(currencyCode):null,limit});});}
 listMyListings({limit=50}={}){return capture(async()=>{this.requireUser();if(!Number.isInteger(limit)||limit<1||limit>100)throw new RangeError('Listing limit must be between 1 and 100.');return this.repository.listMyListings(limit);});}
 canAdmin(){return capture(async()=>{this.requireUser();return Boolean(await this.repository.canAdmin());});}
 createListing({handle:currentHandle,replacementHandle,priceMinorUnits,currencyCode}={}){return capture(async()=>{this.requireUser();const current=handle(currentHandle,'Current username'),replacement=handle(replacementHandle,'Replacement username');if(current===replacement)throw new TypeError('Replacement username must be different.');return this.repository.createListing({handle:current,replacementHandle:replacement,priceMinorUnits:positiveMinor(priceMinorUnits),currencyCode:normalizeCurrencyCode(currencyCode)});});}
 adminListUnclaimed({handle:requestedHandle,priceMinorUnits,currencyCode}={}){return capture(async()=>{this.requireUser();return this.repository.adminListUnclaimed({handle:handle(requestedHandle,'Username'),priceMinorUnits:positiveMinor(priceMinorUnits),currencyCode:normalizeCurrencyCode(currencyCode)});});}
 buy({listingId,idempotencyKey}={}){return capture(async()=>{this.requireUser();return this.repository.buy({listingId:id(listingId),idempotencyKey:key(idempotencyKey)});});}
 cancelListing(listingId){return capture(async()=>{this.requireUser();return this.repository.cancelListing(id(listingId));});}
}
