import { normalizeCurrencyCode } from '../domain/money.js';

const KEY_PATTERN=/^[A-Za-z0-9._:-]{8,160}$/;
const ID_PATTERN=/^[A-Za-z0-9._:-]{1,200}$/;
const MAX_UNITS=1_000_000_000_000n;
const capture=async fn=>{try{return{ok:true,value:await fn()};}catch(error){return{ok:false,error:error instanceof Error?error:new Error(String(error))};}};
const requiredId=(value,label)=>{const id=String(value??'').trim();if(!ID_PATTERN.test(id))throw new TypeError(label+' is required.');return id;};
const key=value=>{const result=String(value??'').trim();if(!KEY_PATTERN.test(result))throw new TypeError('Idempotency key must contain 8–160 safe characters.');return result;};
const positiveUnits=(value,label)=>{let units;try{if(typeof value==='number'&&!Number.isSafeInteger(value))throw new TypeError();units=BigInt(value);}catch{throw new TypeError(label+' must be an integer.');}if(units<=0n||units>MAX_UNITS)throw new RangeError(label+' is outside the supported range.');return units.toString();};
const positiveMinor=(value,label)=>{let amount;try{if(typeof value==='number'&&!Number.isSafeInteger(value))throw new TypeError();amount=BigInt(value);}catch{throw new TypeError(label+' must be integer minor units.');}if(amount<=0n)throw new RangeError(label+' must be positive.');return amount.toString();};

/** Authenticated application boundary for channel equity and bond trading. */
export class ChannelSecuritiesService {
  constructor({repository,getUser}={}) {
    if(!repository)throw new TypeError('Securities repository is required.');
    this.repository=repository;
    this.getUser=getUser||(()=>null);
  }

  requireUser() {
    const user=this.getUser?.();
    if(!user?.id)throw new Error('Authentication is required.');
    return String(user.id);
  }

  getMarkets() {
    return capture(async()=>{this.requireUser();return this.repository.getMarkets();});
  }

  getMyChannels() {
    return capture(async()=>{this.requireUser();return this.repository.getMyChannels();});
  }

  getMarketSnapshot(marketId,{depth=20}={}) {
    return capture(async()=>{
      this.requireUser();
      const id=requiredId(marketId,'Market ID');
      if(!Number.isInteger(depth)||depth<1||depth>50)throw new RangeError('Order-book depth must be between 1 and 50.');
      return this.repository.getMarketSnapshot(id,depth);
    });
  }

  getMyPositions({limit=50}={}) {
    return capture(async()=>{
      this.requireUser();
      if(!Number.isInteger(limit)||limit<1||limit>100)throw new RangeError('Position limit must be between 1 and 100.');
      return this.repository.getMyPositions(limit);
    });
  }

  getMyOrders({limit=50}={}) {
    return capture(async()=>{
      this.requireUser();
      if(!Number.isInteger(limit)||limit<1||limit>100)throw new RangeError('Order limit must be between 1 and 100.');
      return this.repository.getMyOrders(limit);
    });
  }

  getMyBondCashflows({limit=50}={}) {
    return capture(async()=>{
      this.requireUser();
      if(!Number.isInteger(limit)||limit<1||limit>100)throw new RangeError('Cashflow limit must be between 1 and 100.');
      return this.repository.getMyBondCashflows(limit);
    });
  }

  listAdminBondObligations({limit=100}={}) {
    return capture(async()=>{
      this.requireUser();
      if(!Number.isInteger(limit)||limit<1||limit>200)throw new RangeError('Obligation limit must be between 1 and 200.');
      return this.repository.listAdminBondObligations(limit);
    });
  }

  processBondObligations({limit=50}={}) {
    return capture(async()=>{
      this.requireUser();
      if(!Number.isInteger(limit)||limit<1||limit>200)throw new RangeError('Processing limit must be between 1 and 200.');
      return this.repository.processBondObligations(limit);
    });
  }

  issueInstrument(input={}) {
    return capture(async()=>{
      this.requireUser();
      const channelId=requiredId(input.channelId,'Channel ID');
      const type=String(input.instrumentType??'');
      if(!['equity','bond'].includes(type))throw new TypeError('Instrument type must be equity or bond.');
      const symbol=String(input.symbol??'').trim().toUpperCase();
      if(!/^[A-Z][A-Z0-9._-]{1,14}$/.test(symbol))throw new TypeError('Ticker must contain 2–15 uppercase letters, digits or ._- characters.');
      const name=String(input.name??'').trim();
      if(name.length<2||name.length>100)throw new RangeError('Instrument name must contain 2–100 characters.');
      const description=String(input.description??'');
      if(description.length>4000)throw new RangeError('Instrument description cannot exceed 4000 characters.');
      const currencyCode=normalizeCurrencyCode(input.currencyCode);
      const totalUnits=positiveUnits(input.totalUnits,'Total units');
      const initialPriceMinorUnits=positiveMinor(input.initialPriceMinorUnits,'Initial price');
      const parValueMinorUnits=input.parValueMinorUnits==null?null:positiveMinor(input.parValueMinorUnits,'Par value');
      let couponRateBps=null,couponPeriodDays=null,maturityAt=null;
      if(type==='bond'){
        couponRateBps=input.couponRateBps;
        couponPeriodDays=input.couponPeriodDays;
        if(!Number.isInteger(couponRateBps)||couponRateBps<1||couponRateBps>50000)throw new RangeError('Bond coupon rate must be 1–50000 basis points.');
        if(![30,90,180,365].includes(couponPeriodDays))throw new RangeError('Unsupported bond coupon period.');
        if(!parValueMinorUnits)throw new TypeError('Bond face value is required.');
        const date=new Date(input.maturityAt);
        if(!Number.isFinite(date.getTime())||date.getTime()<=Date.now())throw new RangeError('Bond maturity must be in the future.');
        maturityAt=date.toISOString();
      }else if(input.couponRateBps!=null||input.couponPeriodDays!=null||input.maturityAt!=null){
        throw new TypeError('Equity instruments cannot contain bond coupon terms.');
      }
      return this.repository.issueInstrument({
        channelId,instrumentType:type,symbol,name,description,currencyCode,totalUnits,
        initialPriceMinorUnits,parValueMinorUnits,couponRateBps,couponPeriodDays,maturityAt,
        idempotencyKey:key(input.idempotencyKey)
      });
    });
  }

  placeLimitOrder(input={}) {
    return capture(async()=>{
      this.requireUser();
      const marketId=requiredId(input.marketId,'Market ID');
      if(!['buy','sell'].includes(input.side))throw new TypeError('Order side must be buy or sell.');
      const limitPriceMinorUnits=positiveMinor(input.limitPriceMinorUnits,'Limit price');
      const quantityUnits=positiveUnits(input.quantityUnits,'Order quantity');
      const expiresAt=input.expiresAt==null?null:new Date(input.expiresAt);
      if(expiresAt&&(!Number.isFinite(expiresAt.getTime())||expiresAt.getTime()<=Date.now()||expiresAt.getTime()>Date.now()+30*86400000)){
        throw new RangeError('Order expiry must be within the next 30 days.');
      }
      return this.repository.placeLimitOrder({
        marketId,side:input.side,limitPriceMinorUnits,quantityUnits,
        idempotencyKey:key(input.idempotencyKey),expiresAt:expiresAt?.toISOString()??null
      });
    });
  }

  subscribeToQuotes(marketId,onTick) {
    this.requireUser();
    return this.repository.subscribeToQuotes(requiredId(marketId,'Market ID'),onTick);
  }

  cancelOrder(orderId) {
    return capture(async()=>{this.requireUser();return this.repository.cancelOrder(requiredId(orderId,'Order ID'));});
  }
}
