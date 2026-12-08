import test from 'node:test';
import assert from 'node:assert/strict';
import {addMoney,compareMoney,createMoney,formatDecimalAmount,multiplyMoneyByRatio,normalizeCurrencyCode,parseDecimalAmount,subtractMoney} from '../src/domain/money.js';
import {createJournal,createTransferJournal,serializeJournal} from '../src/domain/ledger.js';

test('decimal parsing and formatting use exact integer minor units',()=>{
 assert.equal(parseDecimalAmount('125.40',2),12540n);
 assert.equal(parseDecimalAmount('-0.05',2),-5n);
 assert.equal(formatDecimalAmount(12540n,2,{trimTrailingZeros:false}),'125.40');
 assert.equal(formatDecimalAmount(12500n,2),'125');
});
test('decimal parser rejects grouping and excess precision; money rejects floats',()=>{
 assert.throws(()=>parseDecimalAmount('1,000.00',2),/plain decimal/);
 assert.throws(()=>parseDecimalAmount('1.001',2),/fractional precision/);
 assert.throws(()=>createMoney('LUNA',1.1),/BigInt/);
});
test('currency codes normalize and validate',()=>{
 assert.equal(normalizeCurrencyCode(' luna '),'LUNA');
 assert.equal(normalizeCurrencyCode('RUB-RIM'),'RUB-RIM');
 assert.throws(()=>normalizeCurrencyCode('R'),/currency code/i);
});
test('BigInt arithmetic is exact and rejects cross-currency operations',()=>{
 const a=createMoney('LUNA','900719925474099300000'),b=createMoney('LUNA',700n);
 assert.equal(addMoney(a,b).minorUnits,900719925474099300700n);
 assert.equal(subtractMoney(a,b).minorUnits,900719925474099299300n);
 assert.equal(compareMoney(a,b),1);
 assert.throws(()=>addMoney(a,createMoney('RUB-RIM',1n)),/same currency/);
});
test('rational multiplication uses deterministic half-even rounding',()=>{
 assert.equal(multiplyMoneyByRatio(createMoney('LUNA',1n),1n,2n).minorUnits,0n);
 assert.equal(multiplyMoneyByRatio(createMoney('LUNA',3n),1n,2n).minorUnits,2n);
 assert.equal(multiplyMoneyByRatio(createMoney('LUNA',5n),1n,2n).minorUnits,2n);
 assert.equal(multiplyMoneyByRatio(createMoney('LUNA',-5n),1n,2n).minorUnits,-2n);
 assert.throws(()=>multiplyMoneyByRatio(createMoney('LUNA',1n),1n,0n),/denominator/);
});
test('journal requires balanced debit and credit totals per currency',()=>{
 const journal=createJournal({transactionId:'tx-1',idempotencyKey:'request-1',entries:[
  {accountId:'wallet-a',currencyCode:'LUNA',side:'debit',amountMinorUnits:500n},
  {accountId:'wallet-b',currencyCode:'LUNA',side:'credit',amountMinorUnits:500n}
 ]});
 assert.equal(journal.entries.length,2);
 assert.throws(()=>createJournal({transactionId:'tx-2',idempotencyKey:'request-2',entries:[
  {accountId:'wallet-a',currencyCode:'LUNA',side:'debit',amountMinorUnits:500n},
  {accountId:'wallet-b',currencyCode:'LUNA',side:'credit',amountMinorUnits:499n}
 ]}),/not balanced/);
});
test('multi-currency journals balance each currency independently',()=>{
 assert.doesNotThrow(()=>createJournal({transactionId:'fx-1',idempotencyKey:'fx-1',entries:[
  {accountId:'luna-clearing',currencyCode:'LUNA',side:'debit',amountMinorUnits:100n},
  {accountId:'luna-user',currencyCode:'LUNA',side:'credit',amountMinorUnits:100n},
  {accountId:'rub-user',currencyCode:'RUB-RIM',side:'debit',amountMinorUnits:100n},
  {accountId:'rub-clearing',currencyCode:'RUB-RIM',side:'credit',amountMinorUnits:100n}
 ]}));
});
test('transfer journal accounts for fees without creating or destroying value',()=>{
 const journal=createTransferJournal({transactionId:'transfer-1',idempotencyKey:'idem-1',fromAccountId:'user-a',toAccountId:'user-b',currencyCode:'LUNA',amountMinorUnits:1000n,feeMinorUnits:25n,feeAccountId:'rim-fees'});
 assert.deepEqual(journal.entries.map(e=>[e.side,e.amountMinorUnits]),[['debit',1025n],['credit',1000n],['credit',25n]]);
});
test('transfer journal rejects invalid accounts, amount and fee',()=>{
 const base={transactionId:'transfer-2',idempotencyKey:'idem-2',fromAccountId:'user-a',toAccountId:'user-b',currencyCode:'LUNA',amountMinorUnits:100n};
 assert.throws(()=>createTransferJournal({...base,toAccountId:'user-a'}),/differ/);
 assert.throws(()=>createTransferJournal({...base,amountMinorUnits:0n}),/positive/);
 assert.throws(()=>createTransferJournal({...base,feeMinorUnits:1n}),/Fee account/);
 assert.throws(()=>createTransferJournal({...base,feeMinorUnits:-1n,feeAccountId:'fees'}),/negative/);
});
test('journal JSON serialization converts BigInt to decimal strings',()=>{
 const journal=createTransferJournal({transactionId:'transfer-3',idempotencyKey:'idem-3',fromAccountId:'user-a',toAccountId:'user-b',currencyCode:'LUNA',amountMinorUnits:12345678901234567890n});
 const serialized=serializeJournal(journal);
 assert.equal(serialized.entries[0].amountMinorUnits,'12345678901234567890');
 assert.doesNotThrow(()=>JSON.stringify(serialized));
});
