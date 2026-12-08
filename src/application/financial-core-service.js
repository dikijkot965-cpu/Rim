import { Err, Ok } from '../core/result.js';
import { normalizeCurrencyCode, toMinorUnits } from '../domain/money.js';

const KEY_PATTERN = /^[A-Za-z0-9._:-]{8,200}$/;
const requiredId = (value, label) => {
  const result = String(value ?? '').trim();
  if (!result || result.length > 200) throw new TypeError(`${label} is required.`);
  return result;
};
const positiveMinor = (value, label) => {
  const amount = toMinorUnits(value);
  if (amount <= 0n) throw new RangeError(`${label} must be positive.`);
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
}
