import { Err, Ok } from '../core/result.js';
import { MAX_SIGNED_INT64, normalizeCurrencyCode, toMinorUnits } from '../domain/money.js';

const KEY_PATTERN = /^[A-Za-z0-9._:-]{8,200}$/;
const requiredId = (value, label) => {
  const result = String(value ?? '').trim();
  if (!result || result.length > 200) throw new TypeError(`${label} is required.`);
  return result;
};
const positiveMinor = (value, label) => {
  const amount = toMinorUnits(value);
  if (amount <= 0n) throw new RangeError(`${label} must be positive.`);
  if (amount > MAX_SIGNED_INT64) throw new RangeError(`${label} exceeds the supported signed 64-bit range.`);
  return amount.toString();
};
const key = value => {
  const result = requiredId(value, 'Idempotency key');
  if (!KEY_PATTERN.test(result)) throw new TypeError('Idempotency key must be 8–200 safe characters.');
  return result;
};
const capture = async operation => {
  try { return Ok(await operation()); }
  catch (error) { return Err(error instanceof Error ? error : new Error(String(error))); }
};

/**
 * Application boundary for RIM's closed-loop virtual financial ledger.
 * Authorization is rechecked by PostgreSQL; client-side checks are usability
 * guards only and never grant financial permissions.
 */
export class FinancialCoreService {
  constructor({ repository, getUser } = {}) {
    if (!repository) throw new TypeError('Financial repository is required.');
    this.repository = repository;
    this.getUser = getUser || (() => null);
  }

  requireUser() {
    const user = this.getUser?.();
    if (!user?.id) throw new Error('Authentication is required.');
    return String(user.id);
  }

  async getCurrencies() {
    return capture(async () => {
      this.requireUser();
      return this.repository.getCurrencies();
    });
  }

  async getMyAccounts() {
    return capture(async () => {
      this.requireUser();
      return this.repository.getMyAccounts();
    });
  }

  async getMyTransactions({ limit = 50 } = {}) {
    return capture(async () => {
      this.requireUser();
      if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
        throw new RangeError('Transaction history limit must be between 1 and 100.');
      }
      return this.repository.getMyTransactions(limit);
    });
  }

  async getMyHolds() {
    return capture(async () => {
      this.requireUser();
      return this.repository.getMyHolds();
    });
  }

  async openWallet(currencyCode) {
    return capture(async () => {
      this.requireUser();
      return this.repository.openWallet(normalizeCurrencyCode(currencyCode));
    });
  }

  async transfer({ recipientUserId, currencyCode, amountMinorUnits, idempotencyKey }) {
    return capture(async () => {
      const actorId = this.requireUser();
      const recipient = requiredId(recipientUserId, 'Recipient user ID');
      if (recipient === actorId) throw new TypeError('Self-transfers are not allowed.');
      return this.repository.transfer({
        recipientUserId: recipient,
        currencyCode: normalizeCurrencyCode(currencyCode),
        amountMinorUnits: positiveMinor(amountMinorUnits, 'Transfer amount'),
        idempotencyKey: key(idempotencyKey)
      });
    });
  }

  async createHold({ currencyCode, amountMinorUnits, idempotencyKey, expiresAt }) {
    return capture(async () => {
      this.requireUser();
      const expiry = new Date(expiresAt);
      if (!Number.isFinite(expiry.getTime()) || expiry.getTime() <= Date.now()) {
        throw new RangeError('Hold expiry must be a future timestamp.');
      }
      return this.repository.createHold({
        currencyCode: normalizeCurrencyCode(currencyCode),
        amountMinorUnits: positiveMinor(amountMinorUnits, 'Hold amount'),
        idempotencyKey: key(idempotencyKey),
        expiresAt: expiry.toISOString()
      });
    });
  }

  async releaseHold(holdId) {
    return capture(async () => {
      this.requireUser();
      return this.repository.releaseHold(requiredId(holdId, 'Hold ID'));
    });
  }

  async createCurrency({ currencyCode, name, symbol, fractionDigits = 2, maxSupplyMinorUnits = null }) {
    return capture(async () => {
      this.requireUser();
      const code = normalizeCurrencyCode(currencyCode);
      const label = requiredId(name, 'Currency name');
      const sign = requiredId(symbol, 'Currency symbol');
      if (label.length > 80 || sign.length > 12) throw new RangeError('Currency name or symbol is too long.');
      if (!Number.isInteger(fractionDigits) || fractionDigits < 0 || fractionDigits > 6) {
        throw new RangeError('Currency fraction digits must be between 0 and 6.');
      }
      const cap = maxSupplyMinorUnits == null ? null : positiveMinor(maxSupplyMinorUnits, 'Maximum supply');
      return this.repository.createCurrency({
        currencyCode: code, name: label, symbol: sign, fractionDigits,
        maxSupplyMinorUnits: cap
      });
    });
  }

  async getMyIssuedCurrencies() {
    return capture(async () => {
      this.requireUser();
      return this.repository.getMyIssuedCurrencies();
    });
  }

  async createMyCurrency({ currencyCode, name, symbol, fractionDigits = 2, maxSupplyMinorUnits = null }) {
    return capture(async () => {
      this.requireUser();
      const code = normalizeCurrencyCode(currencyCode);
      if (['RUB','RUB-RIM','LUNA'].includes(code)) throw new TypeError('Reserved platform currency codes cannot be privately issued.');
      const label = requiredId(name, 'Currency name');
      const sign = requiredId(symbol, 'Currency symbol');
      if (label.length > 80 || sign.length > 12) throw new RangeError('Currency name or symbol is too long.');
      if (!Number.isInteger(fractionDigits) || fractionDigits < 0 || fractionDigits > 6) {
        throw new RangeError('Currency fraction digits must be between 0 and 6.');
      }
      const cap = maxSupplyMinorUnits == null ? null : positiveMinor(maxSupplyMinorUnits, 'Maximum supply');
      return this.repository.createMyCurrency({
        currencyCode: code, name: label, symbol: sign, fractionDigits,
        maxSupplyMinorUnits: cap
      });
    });
  }

  async issueMyCurrency({ userId, currencyCode, amountMinorUnits, idempotencyKey }) {
    return capture(async () => {
      this.requireUser();
      return this.repository.issueMyCurrency({
        userId: requiredId(userId, 'Target user ID'),
        currencyCode: normalizeCurrencyCode(currencyCode),
        amountMinorUnits: positiveMinor(amountMinorUnits, 'Issuance amount'),
        idempotencyKey: key(idempotencyKey)
      });
    });
  }

  async issueToUser({ userId, currencyCode, amountMinorUnits, idempotencyKey }) {
    return capture(async () => {
      this.requireUser();
      return this.repository.issueToUser({
        userId: requiredId(userId, 'Target user ID'),
        currencyCode: normalizeCurrencyCode(currencyCode),
        amountMinorUnits: positiveMinor(amountMinorUnits, 'Issuance amount'),
        idempotencyKey: key(idempotencyKey)
      });
    });
  }


  async getPaymentInstructions() {
    return capture(async () => { this.requireUser(); return this.repository.getPaymentInstructions(); });
  }
  async getMyCashRequests({ limit = 30 } = {}) {
    return capture(async () => {
      this.requireUser();
      if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw new RangeError('Cash request limit must be between 1 and 100.');
      return this.repository.getMyCashRequests(limit);
    });
  }
  async createCashRequest({ direction, currencyCode, amountMinorUnits, method, payoutDetails, idempotencyKey }) {
    return capture(async () => {
      this.requireUser();
      if (!['deposit','withdrawal'].includes(direction)) throw new TypeError('Invalid cash request direction.');
      if (!['bank_transfer','phone_transfer'].includes(method)) throw new TypeError('Choose a supported transfer method.');
      const details = requiredId(payoutDetails, 'Payment details');
      if (details.length > 200) throw new RangeError('Payment details are too long.');
      const requestedCurrency = normalizeCurrencyCode(currencyCode);
      if (!['RUB','RUB-RIM'].includes(requestedCurrency)) {
        throw new TypeError('External cash operations are available only in RUB.');
      }
      return this.repository.createCashRequest({
        direction, currencyCode: 'RUB-RIM',
        amountMinorUnits: positiveMinor(amountMinorUnits, 'Cash request amount'),
        method, payoutDetails: details, idempotencyKey: key(idempotencyKey)
      });
    });
  }
  async adminSetPaymentInstructions({ currencyCode, method, details, recipientLabel = 'RIM' }) {
    return capture(async () => {
      this.requireUser();
      const text = requiredId(details, 'Payment instructions');
      if (text.length > 1000) throw new RangeError('Payment instructions are too long.');
      const requestedCurrency = normalizeCurrencyCode(currencyCode);
      if (!['RUB','RUB-RIM'].includes(requestedCurrency)) {
        throw new TypeError('External payment instructions can be configured only for RUB.');
      }
      return this.repository.adminSetPaymentInstructions({
        currencyCode: 'RUB-RIM', method, details: text,
        recipientLabel: requiredId(recipientLabel, 'Recipient label')
      });
    });
  }
  async adminListCashRequests({ status = 'pending', limit = 100 } = {}) {
    return capture(async () => {
      this.requireUser();
      if (!['pending','rejected','settled','all'].includes(status)) throw new TypeError('Invalid cash request status.');
      if (!Number.isInteger(limit) || limit < 1 || limit > 200) throw new RangeError('Admin cash request limit must be between 1 and 200.');
      return this.repository.adminListCashRequests({ status, limit });
    });
  }
  async adminReviewCashRequest({ requestId, decision, adminNote = '', externalReference = '' }) {
    return capture(async () => {
      this.requireUser();
      const id = requiredId(requestId, 'Request ID');
      if (!['settle','reject'].includes(decision)) throw new TypeError('Invalid cash request decision.');
      if (String(adminNote).length > 500 || String(externalReference).length > 120) throw new RangeError('Review details are too long.');
      return this.repository.adminReviewCashRequest({ requestId: id, decision, adminNote, externalReference });
    });
  }

  async getMarkets() {
    return capture(async () => { this.requireUser(); return this.repository.getMarkets(); });
  }

  async getOrderBook(marketId, { depth = 20 } = {}) {
    return capture(async () => {
      this.requireUser();
      const id = requiredId(marketId, 'Market ID');
      if (!Number.isInteger(depth) || depth < 1 || depth > 50) throw new RangeError('Order-book depth must be between 1 and 50.');
      return this.repository.getOrderBook(id, depth);
    });
  }

  async getMyOrders({ limit = 50 } = {}) {
    return capture(async () => {
      this.requireUser();
      if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw new RangeError('Order history limit must be between 1 and 100.');
      return this.repository.getMyOrders(limit);
    });
  }

  async placeLimitOrder({ marketId, side, limitPriceMinorUnits, quantityMinorUnits, idempotencyKey, expiresAt = null }) {
    return capture(async () => {
      this.requireUser();
      const market = requiredId(marketId, 'Market ID');
      if (side !== 'buy' && side !== 'sell') throw new TypeError('Order side must be buy or sell.');
      const price = positiveMinor(limitPriceMinorUnits, 'Limit price');
      const quantity = positiveMinor(quantityMinorUnits, 'Order quantity');
      const expiry = expiresAt == null ? null : new Date(expiresAt);
      if (expiry && (!Number.isFinite(expiry.getTime()) || expiry.getTime() <= Date.now() || expiry.getTime() > Date.now() + 30 * 86400000)) {
        throw new RangeError('Order expiry must be within the next 30 days.');
      }
      return this.repository.placeLimitOrder({
        marketId: market, side, limitPriceMinorUnits: price, quantityMinorUnits: quantity,
        idempotencyKey: key(idempotencyKey), expiresAt: expiry?.toISOString() ?? null
      });
    });
  }

  async cancelOrder(orderId) {
    return capture(async () => { this.requireUser(); return this.repository.cancelOrder(requiredId(orderId, 'Order ID')); });
  }

  async createMarket({ baseCurrencyCode, quoteCurrencyCode }) {
    return capture(async () => {
      this.requireUser();
      const base = normalizeCurrencyCode(baseCurrencyCode);
      const quote = normalizeCurrencyCode(quoteCurrencyCode);
      if (base === quote) throw new TypeError('A market must use two different currencies.');
      if (base === 'RUB' || base === 'RUB-RIM' || quote === 'RUB' || quote === 'RUB-RIM') {
        throw new TypeError('RUB and RUB-RIM are settlement currencies and cannot be traded on an exchange.');
      }
      return this.repository.createMarket({ baseCurrencyCode: base, quoteCurrencyCode: quote });
    });
  }
}
