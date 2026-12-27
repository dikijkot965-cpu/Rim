import test from 'node:test';
import assert from 'node:assert/strict';
import {
  assertCanIssue,
  assertCanTrade,
  assertCanTransfer,
  calculateExchange,
  createCurrencyDefinition,
  createExchangeQuote
} from '../src/domain/currency.js';

function activeCurrency(overrides = {}) {
  return {
    currencyCode: 'LUNA',
    name: 'Luna',
    symbol: 'ℒ',
    issuerType: 'platform',
    issuerId: 'rim-platform',
    fractionDigits: 2,
    status: 'active',
    initialSupplyMinorUnits: 0n,
    maxSupplyMinorUnits: 10000n,
    allowTransfers: true,
    allowTrading: true,
    ...overrides
  };
}

function quote(overrides = {}) {
  return {
    id: 'quote-001',
    baseCurrencyCode: 'LUNA',
    quoteCurrencyCode: 'QTE',
    rateNumerator: 3n,
    rateDenominator: 2n,
    feeBasisPoints: 100,
    issuedAt: '2027-01-01T10:00:00.000Z',
    expiresAt: '2027-01-01T10:10:00.000Z',
    ...overrides
  };
}

test('currency definitions normalize and freeze canonical supply metadata', () => {
  const definition = createCurrencyDefinition(activeCurrency({
    currencyCode: ' luna ',
    name: ' Luna ',
    description: ' Internal unit '
  }));
  assert.equal(definition.currencyCode, 'LUNA');
  assert.equal(definition.name, 'Luna');
  assert.equal(definition.description, 'Internal unit');
  assert.equal(definition.initialSupplyMinorUnits, 0n);
  assert.equal(definition.maxSupplyMinorUnits, 10000n);
  assert.equal(Object.isFrozen(definition), true);
});

test('currency definitions reject invalid issuer, status, precision, flags and supply bounds', () => {
  assert.throws(() => createCurrencyDefinition(activeCurrency({ currencyCode: 'X' })), /currency code/i);
  assert.throws(() => createCurrencyDefinition(activeCurrency({ issuerType: 'government' })), /issuer type/i);
  assert.throws(() => createCurrencyDefinition(activeCurrency({ status: 'enabled' })), /currency status/i);
  assert.throws(() => createCurrencyDefinition(activeCurrency({ fractionDigits: 7 })), /fraction digits/i);
  assert.throws(() => createCurrencyDefinition(activeCurrency({ allowTransfers: 'yes' })), /flags must be booleans/i);
  assert.throws(() => createCurrencyDefinition(activeCurrency({ initialSupplyMinorUnits: -1n })), /cannot be negative/i);
  assert.throws(() => createCurrencyDefinition(activeCurrency({ maxSupplyMinorUnits: 0n })), /must be positive/i);
  assert.throws(() => createCurrencyDefinition(activeCurrency({ initialSupplyMinorUnits: 10001n })), /exceeds its maximum/i);
});

test('issuance is restricted to the active registered issuer and supply cap', () => {
  const currency = activeCurrency();
  assert.equal(assertCanIssue(currency, 'rim-platform', 500n, 250n), 750n);
  assert.throws(() => assertCanIssue(currency, 'other-user', 500n, 250n), /registered currency issuer/i);
  assert.throws(() => assertCanIssue({ ...currency, status: 'draft' }, 'rim-platform', 0n, 1n), /not active/i);
  assert.throws(() => assertCanIssue(currency, 'rim-platform', 0n, 0n), /must be positive/i);
  assert.throws(() => assertCanIssue(currency, 'rim-platform', -1n, 1n), /cannot be negative/i);
  assert.throws(() => assertCanIssue(currency, 'rim-platform', 9999n, 2n), /supply cap/i);
});

test('transfers and trading require active currencies and enabled capabilities', () => {
  const currency = activeCurrency();
  assert.equal(assertCanTransfer(currency, 1n), true);
  assert.equal(assertCanTrade(currency, 1n), true);
  assert.throws(() => assertCanTransfer({ ...currency, allowTransfers: false }, 1n), /transfers are disabled/i);
  assert.throws(() => assertCanTrade({ ...currency, allowTrading: false }, 1n), /trading is disabled/i);
  assert.throws(() => assertCanTransfer(currency, 0n), /must be positive/i);
  assert.throws(() => assertCanTrade({ ...currency, status: 'frozen' }, 1n), /trading is disabled/i);
});

test('exchange quotes validate currencies, rational rate, fee and lifetime', () => {
  const normalized = createExchangeQuote(quote());
  assert.equal(normalized.baseCurrencyCode, 'LUNA');
  assert.equal(normalized.quoteCurrencyCode, 'QTE');
  assert.equal(normalized.rateNumerator, 3n);
  assert.equal(normalized.rateDenominator, 2n);
  assert.equal(normalized.issuedAt, '2027-01-01T10:00:00.000Z');
  assert.throws(() => createExchangeQuote(quote({ quoteCurrencyCode: 'LUNA' })), /different/i);
  assert.throws(() => createExchangeQuote(quote({ rateNumerator: 0n })), /positive rational/i);
  assert.throws(() => createExchangeQuote(quote({ feeBasisPoints: 10000 })), /between 0 and 9999/i);
  assert.throws(() => createExchangeQuote(quote({ expiresAt: '2027-01-01T09:00:00.000Z' })), /after issue time/i);
});

test('exchange calculation preserves exact minor units and deducts target-currency fees', () => {
  const result = calculateExchange(quote(), 1000n, '2027-01-01T10:05:00.000Z');
  assert.equal(result.quoteId, 'quote-001');
  assert.equal(result.sourceAmount.currencyCode, 'LUNA');
  assert.equal(result.sourceAmount.minorUnits, 1000n);
  assert.equal(result.grossAmount.currencyCode, 'QTE');
  assert.equal(result.grossAmount.minorUnits, 1500n);
  assert.equal(result.feeAmount.minorUnits, 15n);
  assert.equal(result.netAmount.minorUnits, 1485n);
  const large = calculateExchange(quote({ rateNumerator: 1n, rateDenominator: 1n, feeBasisPoints: 0 }), 9007199254740993n, '2027-01-01T10:05:00.000Z');
  assert.equal(large.netAmount.minorUnits, 9007199254740993n);
});

test('exchange calculation rejects inactive quotes, nonpositive inputs and zero net output', () => {
  assert.throws(() => calculateExchange(quote(), 1n, '2027-01-01T09:59:59.999Z'), /not active yet/i);
  assert.throws(() => calculateExchange(quote(), 1n, '2027-01-01T10:10:00.000Z'), /expired/i);
  assert.throws(() => calculateExchange(quote(), 0n, '2027-01-01T10:05:00.000Z'), /must be positive/i);
  assert.throws(() => calculateExchange(quote({ rateNumerator: 1n, rateDenominator: 2n }), 1n, '2027-01-01T10:05:00.000Z'), /rounds to zero/i);
  assert.throws(() => calculateExchange(quote({ rateNumerator: 1n, rateDenominator: 1n, feeBasisPoints: 9999 }), 1n, '2027-01-01T10:05:00.000Z'), /consumes the entire output/i);
});
