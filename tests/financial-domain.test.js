import test from 'node:test';
import assert from 'node:assert/strict';
import {addMoney,compareMoney,createMoney,formatDecimalAmount,multiplyMoneyByRatio,normalizeCurrencyCode,parseDecimalAmount,subtractMoney,toExactInteger} from '../src/domain/money.js';
import {createJournal,createTransferJournal,serializeJournal} from '../src/domain/ledger.js';
import {
  assertCanSpend,
  calculateAccountBalance,
  calculateAvailableBalance,
  createFinancialAccount,
  createFinancialHold,
  transitionFinancialHold
} from '../src/domain/financial-account.js';
import {
  assertCanIssue,
  assertCanTrade,
  assertCanTransfer,
  calculateExchange,
  createCurrencyDefinition,
  createExchangeQuote
} from '../src/domain/currency.js';

const lunaCurrency = (overrides = {}) => createCurrencyDefinition({
  currencyCode: 'LUNA',
  name: 'Римская Луна',
  symbol: 'L',
  issuerType: 'central_bank',
  issuerId: 'rcb',
  fractionDigits: 2,
  status: 'active',
  initialSupplyMinorUnits: 100000n,
  maxSupplyMinorUnits: 200000n,
  allowTransfers: true,
  allowTrading: true,
  ...overrides
});

test('currency definition validates issuer, precision and supply bounds', () => {
  const currency = lunaCurrency();
  assert.equal(currency.currencyCode, 'LUNA');
  assert.equal(currency.initialSupplyMinorUnits, 100000n);
  assert.equal(currency.maxSupplyMinorUnits, 200000n);
  assert.equal(Object.isFrozen(currency), true);
  assert.throws(() => lunaCurrency({ initialSupplyMinorUnits: 200001n }), /exceeds/);
  assert.throws(() => lunaCurrency({ fractionDigits: 7 }), /fraction digits/);
});

test('currency issuance is issuer-only and enforces the supply cap', () => {
  const currency = lunaCurrency();
  assert.equal(assertCanIssue(currency, 'rcb', 100000n, 50000n), 150000n);
  assert.throws(() => assertCanIssue(currency, 'user-1', 100000n, 1n), /issuer/);
  assert.throws(() => assertCanIssue(currency, 'rcb', 190000n, 20000n), /supply cap/);
  assert.throws(() => assertCanIssue(lunaCurrency({ status: 'frozen' }), 'rcb', 100000n, 1n), /not active/);
});

test('currency transfer and trading flags are independently enforced', () => {
  assert.equal(assertCanTransfer(lunaCurrency({ allowTrading: false }), 1n), true);
  assert.throws(() => assertCanTrade(lunaCurrency({ allowTrading: false }), 1n), /trading is disabled/);
  assert.throws(() => assertCanTransfer(lunaCurrency({ allowTransfers: false }), 1n), /transfers are disabled/);
  assert.equal(assertCanTrade(lunaCurrency(), 1n), true);
});

test('exchange quotes calculate exact gross, fee and net amounts', () => {
  const quote = createExchangeQuote({
    id: 'quote-1',
    baseCurrencyCode: 'LUNA',
    quoteCurrencyCode: 'RUB-RIM',
    rateNumerator: 2n,
    rateDenominator: 1n,
    feeBasisPoints: 100,
    issuedAt: '2026-12-08T10:00:00.000Z',
    expiresAt: '2026-12-08T11:00:00.000Z'
  });
  const result = calculateExchange(quote, 1000n, '2026-12-08T10:30:00.000Z');
  assert.equal(result.grossAmount.minorUnits, 2000n);
  assert.equal(result.feeAmount.minorUnits, 20n);
  assert.equal(result.netAmount.minorUnits, 1980n);
  assert.equal(result.netAmount.currencyCode, 'RUB-RIM');
});

test('exchange quote rejects invalid pairs, rates, fees and expired quotes', () => {
  const base = {
    id: 'quote-2', baseCurrencyCode: 'LUNA', quoteCurrencyCode: 'RUB-RIM',
    rateNumerator: 1n, rateDenominator: 1n,
    issuedAt: '2026-12-08T10:00:00.000Z',
    expiresAt: '2026-12-08T11:00:00.000Z'
  };
  assert.throws(() => createExchangeQuote({ ...base, quoteCurrencyCode: 'LUNA' }), /different/);
  assert.throws(() => createExchangeQuote({ ...base, rateNumerator: 0n }), /positive rational/);
  assert.throws(() => createExchangeQuote({ ...base, feeBasisPoints: 10000 }), /basis points/);
  const quote = createExchangeQuote(base);
  assert.throws(() => calculateExchange(quote, 100n, '2026-12-08T11:00:00.000Z'), /expired/);
  assert.throws(() => calculateExchange(quote, 100n, '2026-12-08T09:59:59.000Z'), /not active yet/);
  assert.throws(() => calculateExchange(quote, 0n, '2026-12-08T10:30:00.000Z'), /positive/);
});

test('exchange rejects a quote whose fee consumes all rounded output', () => {
  const quote = createExchangeQuote({
    id: 'quote-3', baseCurrencyCode: 'LUNA', quoteCurrencyCode: 'RUB-RIM',
    rateNumerator: 1n, rateDenominator: 1n, feeBasisPoints: 9999,
    issuedAt: '2026-12-08T10:00:00.000Z',
    expiresAt: '2026-12-08T11:00:00.000Z'
  });
  assert.throws(() => calculateExchange(quote, 1n, '2026-12-08T10:30:00.000Z'), /consumes the entire output/);
});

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
test('exact integer parser accepts only canonical decimal integer representations',()=>{
 assert.equal(toExactInteger(12),12n);
 assert.equal(toExactInteger(9007199254740993n),9007199254740993n);
 assert.equal(toExactInteger('9007199254740993'),9007199254740993n);
 for(const value of ['0x10','+5',' 5 ','05','1e3','5.0']) assert.throws(()=>toExactInteger(value),/canonical integer string/i);
 assert.throws(()=>toExactInteger(Number.MAX_SAFE_INTEGER+1),/safe integer/i);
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

const userLiabilityAccount = (overrides = {}) => createFinancialAccount({
  id: 'user-wallet',
  ownerType: 'user',
  ownerId: 'user-1',
  currencyCode: 'LUNA',
  accountType: 'liability',
  ...overrides
});
const fundedWalletEntries = [
  { accountId: 'user-wallet', currencyCode: 'LUNA', side: 'credit', amountMinorUnits: 1000n }
];

test('financial accounts derive the correct normal side and remain immutable', () => {
  const asset = createFinancialAccount({
    id: 'treasury-cash', ownerType: 'treasury', ownerId: 'rim',
    currencyCode: 'RUB-RIM', accountType: 'asset'
  });
  const liability = userLiabilityAccount();
  assert.equal(asset.normalSide, 'debit');
  assert.equal(liability.normalSide, 'credit');
  assert.equal(Object.isFrozen(liability), true);
  assert.throws(() => createFinancialAccount({
    id: 'bad', ownerType: 'unknown', ownerId: 'x',
    currencyCode: 'LUNA', accountType: 'asset'
  }), /owner type/);
});

test('account balances follow double-entry normal-side semantics', () => {
  const asset = createFinancialAccount({
    id: 'cash', ownerType: 'treasury', ownerId: 'rim',
    currencyCode: 'LUNA', accountType: 'asset'
  });
  const entries = [
    { accountId: 'cash', currencyCode: 'LUNA', side: 'debit', amountMinorUnits: 500n },
    { accountId: 'cash', currencyCode: 'LUNA', side: 'credit', amountMinorUnits: 125n }
  ];
  assert.equal(calculateAccountBalance(asset, entries), 375n);
  assert.equal(calculateAccountBalance(userLiabilityAccount(), fundedWalletEntries), 1000n);
});

test('account balance rejects mismatched currency and invalid journal entries', () => {
  assert.throws(() => calculateAccountBalance(userLiabilityAccount(), [
    { accountId: 'user-wallet', currencyCode: 'RUB-RIM', side: 'credit', amountMinorUnits: 100n }
  ]), /currency/);
  assert.throws(() => calculateAccountBalance(userLiabilityAccount(), [
    { accountId: 'user-wallet', currencyCode: 'LUNA', side: 'credit', amountMinorUnits: 0n }
  ]), /positive/);
});

test('active unexpired holds reduce available balance while expired holds do not', () => {
  const account = userLiabilityAccount();
  const active = createFinancialHold({
    id: 'hold-1', accountId: account.id, currencyCode: 'LUNA',
    amountMinorUnits: 250n, createdAt: '2026-12-08T10:00:00.000Z',
    expiresAt: '2026-12-08T11:00:00.000Z'
  });
  const expired = transitionFinancialHold(active, 'expire', '2026-12-08T11:00:00.000Z');
  const result = calculateAvailableBalance(
    account, fundedWalletEntries, [active, expired], '2026-12-08T10:30:00.000Z'
  );
  assert.equal(result.balanceMinorUnits, 1000n);
  assert.equal(result.reservedMinorUnits, 250n);
  assert.equal(result.availableMinorUnits, 750n);
});

test('spend validation respects holds, account status and overdraft policy', () => {
  const account = userLiabilityAccount();
  const hold = createFinancialHold({
    id: 'hold-2', accountId: account.id, currencyCode: 'LUNA',
    amountMinorUnits: 250n, createdAt: '2026-12-08T10:00:00.000Z',
    expiresAt: '2026-12-08T12:00:00.000Z'
  });
  const result = assertCanSpend(
    account, fundedWalletEntries, [hold], 700n, '2026-12-08T10:30:00.000Z'
  );
  assert.equal(result.remainingAvailableMinorUnits, 50n);
  assert.throws(() => assertCanSpend(
    account, fundedWalletEntries, [hold], 751n, '2026-12-08T10:30:00.000Z'
  ), /Insufficient/);
  assert.throws(() => assertCanSpend(
    userLiabilityAccount({ status: 'frozen' }), fundedWalletEntries, [], 1n
  ), /not active/);
});

test('overdraft is explicit and never inferred from account type', () => {
  const noOverdraft = userLiabilityAccount();
  const overdraft = userLiabilityAccount({
    allowOverdraft: true,
    overdraftLimitMinorUnits: 100n
  });
  assert.throws(() => userLiabilityAccount({ allowOverdraft: true }), /positive explicit limit/);
  assert.throws(() => userLiabilityAccount({ overdraftLimitMinorUnits: 1n }), /requires allowOverdraft/);
  assert.throws(() => userLiabilityAccount({
    allowOverdraft: true,
    overdraftLimitMinorUnits: -1n
  }), /cannot be negative/);
  assert.throws(() => assertCanSpend(noOverdraft, [], [], 1n), /overdraft limit exceeded/);
  assert.equal(assertCanSpend(overdraft, [], [], 100n).remainingAvailableMinorUnits, -100n);
  assert.throws(() => assertCanSpend(overdraft, [], [], 101n), /overdraft limit exceeded/);
});

test('hold transitions are one-way and enforce expiry', () => {
  const hold = createFinancialHold({
    id: 'hold-3', accountId: 'user-wallet', currencyCode: 'LUNA',
    amountMinorUnits: 100n, createdAt: '2026-12-08T10:00:00.000Z',
    expiresAt: '2026-12-08T11:00:00.000Z'
  });
  assert.equal(transitionFinancialHold(hold, 'capture', '2026-12-08T10:30:00.000Z').status, 'captured');
  assert.equal(transitionFinancialHold(hold, 'release', '2026-12-08T10:30:00.000Z').status, 'released');
  assert.throws(() => transitionFinancialHold(hold, 'capture', '2026-12-08T11:00:00.000Z'), /expired/);
  assert.throws(() => transitionFinancialHold(hold, 'expire', '2026-12-08T10:59:59.000Z'), /before its expiry/);
  assert.throws(() => transitionFinancialHold(
    transitionFinancialHold(hold, 'release', '2026-12-08T10:30:00.000Z'),
    'capture', '2026-12-08T10:45:00.000Z'
  ), /Only active/);
});
