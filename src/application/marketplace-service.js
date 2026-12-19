import { normalizeCurrencyCode } from '../domain/money.js';

const ID=/^[A-Za-z0-9._:-]{1,128}$/;
const IDEMPOTENCY=/^[A-Za-z0-9._:-]{8,160}$/;
const CATEGORIES=new Set(['electronics','home','clothing','books','stationery','toys','pets','beauty','groceries','garden','craft','digital_goods']);
const capture=async fn=>{try{return{ok:true,value:await fn()};}catch(error){return{ok:false,error:error instanceof Error?error:new Error(String(error))};}};
const requiredId=(value,label)=>{const result=String(value??'').trim();if(!ID.test(result))throw new TypeError(label+' is invalid.');return result;};
const key=value=>{const result=String(value??'').trim();if(!IDEMPOTENCY.test(result))throw new TypeError('Idempotency key must contain 8–160 safe characters.');return result;};
const positiveMinor=value=>{let amount;try{if(typeof value==='number'&&!Number.isSafeInteger(value))throw new TypeError();amount=BigInt(value);}catch{throw new TypeError('Price must be integer minor units.');}if(amount<=0n||amount>9223372036854775807n)throw new RangeError('Price is outside the supported range.');return amount.toString();};
const safeImages=value=>{
  if(!Array.isArray(value)||value.length<1||value.length>12)throw new RangeError('A product must contain 1–12 images.');
  return value.map(item=>{let url;try{url=new URL(String(item));}catch{throw new TypeError('Product images must be valid HTTPS URLs.');}if(url.protocol!=='https:'||url.username||url.password)throw new TypeError('Product images must be valid HTTPS URLs.');return url.toString();});
};
const attributes=value=>{
  if(!value||typeof value!=='object'||Array.isArray(value))throw new TypeError('Product attributes must be an object.');
  const entries=Object.entries(value);if(entries.length>40)throw new RangeError('A product may contain at most 40 characteristics.');
  const result={};
  for(const [name,item] of entries){const k=String(name).trim();if(!k||k.length>60||!['string','number','boolean'].includes(typeof item)||typeof item==='number'&&!Number.isFinite(item))throw new TypeError('Invalid product characteristic.');const v=String(item);if(v.length<1||v.length>240)throw new RangeError('Product characteristic value is too long.');result[k]=v;}
  return result;
};

/** Authenticated application boundary for the moderated RIM Market. */
export class MarketplaceService {
  constructor({repository,getUser}={}){if(!repository)throw new TypeError('Marketplace repository is required.');this.repository=repository;this.getUser=getUser||(()=>null);}
  requireUser(){const user=this.getUser?.();if(!user?.id)throw new Error('Authentication is required.');return String(user.id);}
  registerSeller(input={}){return capture(async()=>{this.requireUser();const displayName=String(input.displayName??'').trim(),about=String(input.about??'');if(displayName.length<2||displayName.length>100||about.length>2000)throw new RangeError('Seller profile fields are outside supported limits.');return this.repository.registerSeller({displayName,about});});}
  createProduct(input={}){return capture(async()=>{this.requireUser();const category=String(input.category??'');if(!CATEGORIES.has(category))throw new TypeError('Unsupported product category.');const name=String(input.name??'').trim(),description=String(input.description??'').trim(),brand=input.brand==null?null:String(input.brand).trim()||null;if(name.length<3||name.length>140||description.length<10||description.length>5000||brand&&brand.length>80)throw new RangeError('Product text fields are outside supported limits.');const stockQuantity=input.stockQuantity;if(!Number.isInteger(stockQuantity)||stockQuantity<0||stockQuantity>1000000)throw new RangeError('Invalid stock quantity.');const ageRestriction=Number(input.ageRestriction??0);if(!Number.isInteger(ageRestriction)||ageRestriction<0||ageRestriction>21)throw new RangeError('Invalid age restriction.');if(input.requiresAgeVerification!=null&&typeof input.requiresAgeVerification!=='boolean')throw new TypeError('Age verification flag must be boolean.');return this.repository.createProduct({category,name,description,brand,currencyCode:normalizeCurrencyCode(input.currencyCode),priceMinorUnits:positiveMinor(input.priceMinorUnits),stockQuantity,images:safeImages(input.images),attributes:attributes(input.attributes??{}),ageRestriction,requiresAgeVerification:input.requiresAgeVerification===true});});}
  listProducts({query='',category=null,limit=30,offset=0}={}){return capture(async()=>{this.requireUser();if(category!=null&&!CATEGORIES.has(category))throw new TypeError('Unsupported product category.');if(!Number.isInteger(limit)||limit<1||limit>100||!Number.isInteger(offset)||offset<0||offset>10000)throw new RangeError('Invalid catalogue pagination.');return this.repository.listProducts({query:String(query).trim().slice(0,80),category,limit,offset});});}
  listPendingSellers({limit=50}={}){return capture(async()=>{this.requireUser();if(!Number.isInteger(limit)||limit<1||limit>100)throw new RangeError('Moderation limit must be between 1 and 100.');return this.repository.listPendingSellers(limit);});}
  listPendingProducts({limit=50}={}){return capture(async()=>{this.requireUser();if(!Number.isInteger(limit)||limit<1||limit>100)throw new RangeError('Moderation limit must be between 1 and 100.');return this.repository.listPendingProducts(limit);});}
  reviewSeller({sellerId,status}={}){return capture(async()=>{this.requireUser();const id=requiredId(sellerId,'Seller ID');if(!['active','suspended'].includes(status))throw new TypeError('Invalid seller review status.');return this.repository.reviewSeller({sellerId:id,status});});}
  moderateProduct({productId,status,note=''}={}){return capture(async()=>{this.requireUser();const id=requiredId(productId,'Product ID');if(!['active','rejected'].includes(status)||String(note).length>500)throw new TypeError('Invalid product moderation decision.');return this.repository.moderateProduct({productId:id,status,note:String(note)});});}
  placeOrder({productId,quantity,idempotencyKey}={}){return capture(async()=>{this.requireUser();const id=requiredId(productId,'Product ID');if(!Number.isInteger(quantity)||quantity<1||quantity>10000)throw new RangeError('Order quantity must be between 1 and 10000.');return this.repository.placeOrder({productId:id,quantity,idempotencyKey:key(idempotencyKey)});});}
  shipOrder(orderId){return capture(async()=>{this.requireUser();return this.repository.shipOrder(requiredId(orderId,'Order ID'));});}
  completeOrder(orderId){return capture(async()=>{this.requireUser();return this.repository.completeOrder(requiredId(orderId,'Order ID'));});}
  createReview({orderId,rating,body=''}={}){return capture(async()=>{this.requireUser();const id=requiredId(orderId,'Order ID');if(!Number.isInteger(rating)||rating<1||rating>5||String(body).length>2000)throw new RangeError('Invalid review.');return this.repository.createReview({orderId:id,rating,body:String(body)});});}
  getMyOrders({limit=50}={}){return capture(async()=>{this.requireUser();if(!Number.isInteger(limit)||limit<1||limit>100)throw new RangeError('Order limit must be between 1 and 100.');return this.repository.getMyOrders(limit);});}
}
