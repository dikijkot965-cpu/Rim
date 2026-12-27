import {
  assertCanIssue,
  assertCanTrade,
  assertCanTransfer,
  calculateExchange,
  createCurrencyDefinition,
  createExchangeQuote
} from '../../src/domain/currency.ts';
import type {
  CurrencyDefinitionInput,
  CurrencyIssuerType,
  CurrencyStatus,
  ExchangeQuoteInput
} from '../../src/domain/currency.ts';

const issuer: CurrencyIssuerType = 'central_bank';
const status: CurrencyStatus = 'active';
const definition: CurrencyDefinitionInput = {
  currencyCode: 'RUB-RIM',
  name: 'Рубль RIM',
  symbol: '₽R',
  issuerType: issuer,
  issuerId: 'rim-central-bank',
  status,
  initialSupplyMinorUnits: 0n,
  maxSupplyMinorUnits: 100000000n
};
const currency = createCurrencyDefinition(definition);
const nextSupply: bigint = assertCanIssue(currency, 'rim-central-bank', 100n, 25n);
const transferable: true = assertCanTransfer(currency, 1n);
const tradable: true = assertCanTrade(currency, 1n);
const quoteInput: ExchangeQuoteInput = {
  id: 'quote-typecheck',
  baseCurrencyCode: 'RUB-RIM',
  quoteCurrencyCode: 'LUNA',
  rateNumerator: 1n,
  rateDenominator: 1n,
  expiresAt: '2027-01-01T00:10:00.000Z'
};
const quote = createExchangeQuote(quoteInput);
const result = calculateExchange(quote, 100n, '2027-01-01T00:05:00.000Z');

// @ts-expect-error unsupported issuer values are rejected by TypeScript callers
const invalidIssuer: CurrencyIssuerType = 'unknown';
// @ts-expect-error unsupported currency statuses are rejected by TypeScript callers
const invalidStatus: CurrencyStatus = 'enabled';

void [nextSupply, transferable, tradable, result, invalidIssuer, invalidStatus];
