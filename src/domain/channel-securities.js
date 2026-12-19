import { MAX_SIGNED_INT64, normalizeCurrencyCode, toExactInteger } from './money.js';

const ID = /^[A-Za-z0-9._:-]{1,200}$/;
const SECURITY_CODE = /^[A-Z][A-Z0-9._-]{1,14}$/;
const MAX_SECURITY_UNITS = 1_000_000_000_000n;
const integer = (value,label) => {
  try { return toExactInteger(value,label); }
  catch { throw new TypeError(label+' must be a canonical integer.'); }
};
const positiveUnits = (value,label='Units') => {
  const amount=integer(value,label);
  if(amount<=0n)throw new RangeError(label+' must be positive.');
  if(amount>MAX_SECURITY_UNITS)throw new RangeError(label+' exceeds the supported issuance limit.');
  return amount;
};
const positiveMinorUnits = (value,label='Amount') => {
  const amount=integer(value,label);
  if(amount<=0n)throw new RangeError(label+' must be positive.');
  if(amount>MAX_SIGNED_INT64)throw new RangeError(label+' exceeds the supported signed 64-bit range.');
  return amount;
};
const nonNegativeUnits = (value,label='Units') => {
  const amount=integer(value,label);
  if(amount<0n)throw new RangeError(label+' cannot be negative.');
  return amount;
};
const required = (value,label) => {
  const text=String(value??'').trim();
  if(!ID.test(text))throw new TypeError(label+' is invalid.');
  return text;
};
const roundHalfEven = (n,d) => {
  if(d<=0n)throw new RangeError('Denominator must be positive.');
  const sign=n<0n?-1n:1n,a=n<0n?-n:n;
  let q=a/d;const r=a%d;
  if(r*2n>d||(r*2n===d&&q%2n===1n))q+=1n;
  return q*sign;
};
const timestamp = (value,label) => {
  const ms=value instanceof Date?value.getTime():Date.parse(String(value??''));
  if(!Number.isFinite(ms))throw new TypeError(label+' must be a valid ISO date.');
  return new Date(ms).toISOString();
};

/** Immutable definition of a channel-issued, closed-loop virtual security. */
export function createChannelSecurity(input={}) {
  const type=input.type;
  if(!['equity','bond'].includes(type))throw new TypeError('Security type must be equity or bond.');
  const channelId=required(input.channelId,'Channel ID');
  const issuerUserId=required(input.issuerUserId,'Issuer user ID');
  const code=String(input.code??'').trim().toUpperCase();
  if(!SECURITY_CODE.test(code))throw new TypeError('Security code must contain 2–15 uppercase letters, digits or ._- characters.');
  const name=String(input.name??'').trim();
  if(name.length<2||name.length>100)throw new RangeError('Security name must contain 2–100 characters.');
  const totalUnits=positiveUnits(input.totalUnits,'Total units');
  const quoteCurrencyCode=normalizeCurrencyCode(input.quoteCurrencyCode);
  const initialPriceMinorUnits=positiveMinorUnits(input.initialPriceMinorUnits,'Initial price');
  const createdAt=timestamp(input.createdAt??new Date(),'Creation time');

  if(type==='equity') {
    if(input.parValueMinorUnits!=null||input.couponRateBps!=null||input.couponPeriodDays!=null||input.maturityAt!=null) {
      throw new TypeError('Equity instruments cannot contain bond terms.');
    }
    return Object.freeze({type,channelId,issuerUserId,code,name,totalUnits,quoteCurrencyCode,
      initialPriceMinorUnits,createdAt,status:input.status??'draft'});
  }

  const parValueMinorUnits=positiveMinorUnits(input.parValueMinorUnits,'Bond par value');
  const couponRateBps=Number(input.couponRateBps);
  const couponPeriodDays=Number(input.couponPeriodDays);
  if(!Number.isInteger(couponRateBps)||couponRateBps<1||couponRateBps>50000) {
    throw new RangeError('Bond coupon rate must be an integer from 1 to 50000 basis points.');
  }
  if(![30,90,180,365].includes(couponPeriodDays))throw new RangeError('Unsupported bond coupon period.');
  const issuedAt=timestamp(input.issuedAt??createdAt,'Issue date');
  const maturityAt=timestamp(input.maturityAt,'Maturity date');
  if(Date.parse(maturityAt)<=Date.parse(issuedAt))throw new RangeError('Maturity must be after issue date.');
  return Object.freeze({type,channelId,issuerUserId,code,name,totalUnits,quoteCurrencyCode,
    initialPriceMinorUnits,parValueMinorUnits,couponRateBps,couponPeriodDays,
    issuedAt,maturityAt,createdAt,status:input.status??'draft'});
}

/** Exact coupon amount for a whole bond position, rounded half-to-even once. */
export function calculateBondCoupon({parValueMinorUnits,units,couponRateBps,couponPeriodDays}) {
  const face=positiveMinorUnits(parValueMinorUnits,'Bond par value');
  const quantity=positiveUnits(units,'Bond units');
  const rate=Number(couponRateBps),period=Number(couponPeriodDays);
  if(!Number.isInteger(rate)||rate<1||rate>50000)throw new RangeError('Invalid coupon rate.');
  if(![30,90,180,365].includes(period))throw new RangeError('Invalid coupon period.');
  const amountMinorUnits=roundHalfEven(face*quantity*BigInt(rate)*BigInt(period),10000n*365n);
  if(amountMinorUnits>MAX_SIGNED_INT64)throw new RangeError('Bond coupon exceeds the supported signed 64-bit range.');
  return Object.freeze({amountMinorUnits});
}

export function calculateEquityMarketValue({priceMinorUnits,outstandingUnits}) {
  return positiveMinorUnits(priceMinorUnits,'Share price')*positiveUnits(outstandingUnits,'Outstanding units');
}

export function calculateOwnershipBasisPoints({ownedUnits,totalUnits}) {
  const owned=nonNegativeUnits(ownedUnits,'Owned units');
  const total=positiveUnits(totalUnits,'Total units');
  if(owned>total)throw new RangeError('Owned units must be between zero and total issued units.');
  return roundHalfEven(owned*10000n,total);
}

export function assertChannelSecurityTradable(security,{channelActive,issuerVerified,marketActive}={}) {
  if(!security||!['equity','bond'].includes(security.type))throw new TypeError('Unknown channel security.');
  if(security.status!=='active')throw new Error('Security is not active.');
  if(channelActive!==true)throw new Error('The issuing channel is unavailable.');
  if(issuerVerified!==true)throw new Error('The channel issuer has not been verified.');
  if(marketActive!==true)throw new Error('The security market is not active.');
  if(security.type==='bond'&&Date.now()>=Date.parse(security.maturityAt)) {
    throw new Error('Matured bonds cannot accept new buy orders.');
  }
  return true;
}
