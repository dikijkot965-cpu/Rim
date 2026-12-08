/**
 * Pure double-entry journal invariants. Persistence, authorization and locking
 * are server responsibilities and are intentionally not implemented here.
 */
import { normalizeCurrencyCode, toMinorUnits } from './money.js';

const requiredText=(value,label,max=160)=>{
 const text=String(value??'').trim();
 if(!text||text.length>max) throw new TypeError(`${label} must contain 1–${max} characters.`);
 return text;
};

export function createJournal({transactionId,idempotencyKey,reference=null,description='',entries}) {
 const id=requiredText(transactionId,'Transaction ID');
 const key=requiredText(idempotencyKey,'Idempotency key');
 if(!Array.isArray(entries)||entries.length<2) throw new TypeError('A journal needs at least two entries.');
 const normalized=entries.map((entry,index)=>{
  const accountId=requiredText(entry?.accountId,`Entry ${index+1} account ID`);
  const currencyCode=normalizeCurrencyCode(entry?.currencyCode);
  if(entry?.side!=='debit'&&entry?.side!=='credit') throw new TypeError('Entry side must be debit or credit.');
  const amountMinorUnits=toMinorUnits(entry?.amountMinorUnits);
  if(amountMinorUnits<=0n) throw new RangeError('Journal entry amount must be positive.');
  return Object.freeze({accountId,currencyCode,side:entry.side,amountMinorUnits});
 });
 const totals=new Map();
 for(const entry of normalized){
  const value=totals.get(entry.currencyCode)||{debit:0n,credit:0n};
  value[entry.side]+=entry.amountMinorUnits; totals.set(entry.currencyCode,value);
 }
 for(const [currency,value] of totals){
  if(value.debit===0n||value.credit===0n||value.debit!==value.credit) throw new RangeError(`Journal is not balanced for ${currency}.`);
 }
 return Object.freeze({
  transactionId:id,idempotencyKey:key,
  reference:reference==null?null:requiredText(reference,'Reference',240),
  description:String(description??'').trim().slice(0,500),
  entries:Object.freeze(normalized)
 });
}

/** Debit sender liability; credit recipient and optional fee-revenue account. */
export function createTransferJournal({
 transactionId,idempotencyKey,fromAccountId,toAccountId,currencyCode,
 amountMinorUnits,feeMinorUnits=0n,feeAccountId=null,reference=null,description='Internal transfer'
}) {
 const from=requiredText(fromAccountId,'Sender account ID');
 const to=requiredText(toAccountId,'Recipient account ID');
 if(from===to) throw new TypeError('Sender and recipient accounts must differ.');
 const currency=normalizeCurrencyCode(currencyCode);
 const amount=toMinorUnits(amountMinorUnits), fee=toMinorUnits(feeMinorUnits);
 if(amount<=0n) throw new RangeError('Transfer amount must be positive.');
 if(fee<0n) throw new RangeError('Transfer fee cannot be negative.');
 const entries=[
  {accountId:from,currencyCode:currency,side:'debit',amountMinorUnits:amount+fee},
  {accountId:to,currencyCode:currency,side:'credit',amountMinorUnits:amount}
 ];
 if(fee>0n){
  const feeAccount=requiredText(feeAccountId,'Fee account ID');
  if(feeAccount===from||feeAccount===to) throw new TypeError('Fee account must differ from sender and recipient.');
  entries.push({accountId:feeAccount,currencyCode:currency,side:'credit',amountMinorUnits:fee});
 }else if(feeAccountId!=null) throw new TypeError('Fee account requires a positive fee.');
 return createJournal({transactionId,idempotencyKey,reference,description,entries});
}

export function serializeJournal(journal) {
 const value=createJournal(journal);
 return {
  transactionId:value.transactionId,idempotencyKey:value.idempotencyKey,
  reference:value.reference,description:value.description,
  entries:value.entries.map(entry=>({...entry,amountMinorUnits:entry.amountMinorUnits.toString()}))
 };
}
