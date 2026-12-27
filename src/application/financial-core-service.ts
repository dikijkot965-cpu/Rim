import { MAX_SIGNED_INT64, normalizeCurrencyCode, toMinorUnits } from '../domain/money.js';

type ServiceResult<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: Error };
type AuthenticatedUser = { readonly id: string };
export interface FinancialRepository {
  getCurrencies(): Promise<unknown>;
  getMyAccounts(): Promise<unknown>;
  getMyTransactions(limit: number): Promise<unknown>;
  getMyHolds(): Promise<unknown>;
  openWallet(currencyCode: string): Promise<unknown>;
  transfer(input: { recipientUserId: string; currencyCode: string; amountMinorUnits: MinorUnitsInput; idempotencyKey: string }): Promise<unknown>;
  createHold(input: { currencyCode: string; amountMinorUnits: MinorUnitsInput; idempotencyKey: string; expiresAt: string }): Promise<unknown>;
  releaseHold(holdId: string): Promise<unknown>;
  createCurrency(input: CurrencyCreationInput & { fractionDigits: number; maxSupplyMinorUnits: string | null }): Promise<unknown>;
  createMyCurrency(input: CurrencyCreationInput & { fractionDigits: number; maxSupplyMinorUnits: string | null }): Promise<unknown>;
  getMyIssuedCurrencies(): Promise<unknown>;
  issueMyCurrency(input: { userId: string; currencyCode: string; amountMinorUnits: string; idempotencyKey: string }): Promise<unknown>;
  issueToUser(input: { userId: string; currencyCode: string; amountMinorUnits: string; idempotencyKey: string }): Promise<unknown>;
  getPaymentInstructions(): Promise<unknown>;
  getMyCashRequests(limit: number): Promise<unknown>;
  createCashRequest(input: { direction: CashDirection; currencyCode: 'RUB-RIM'; amountMinorUnits: string; method: CashMethod; payoutDetails: string; idempotencyKey: string }): Promise<unknown>;
  adminSetPaymentInstructions(input: { currencyCode: 'RUB-RIM'; method: CashMethod; details: string; recipientLabel: string }): Promise<unknown>;
  adminListCashRequests(input: { status: CashStatus; limit: number }): Promise<unknown>;
  adminReviewCashRequest(input: { requestId: string; decision: CashDecision; adminNote: string; externalReference: string }): Promise<unknown>;
  getMarkets(): Promise<unknown>;
  getOrderBook(marketId: string, depth: number): Promise<unknown>;
  getMyOrders(limit: number): Promise<unknown>;
  placeLimitOrder(input: { marketId: string; side: OrderSide; limitPriceMinorUnits: string; quantityMinorUnits: string; idempotencyKey: string; expiresAt: string | null }): Promise<unknown>;
  cancelOrder(orderId: string): Promise<unknown>;
  createMarket(input: { baseCurrencyCode: string; quoteCurrencyCode: string }): Promise<unknown>;
}
type UserResolver = () => AuthenticatedUser | null | undefined;
type MinorUnitsInput = bigint | string;
type CurrencyCreationInput = {
  currencyCode: string; name: string; symbol: string; fractionDigits?: number; maxSupplyMinorUnits?: MinorUnitsInput | null;
};
type OrderSide = 'buy' | 'sell';
type CashDirection = 'deposit' | 'withdrawal';
type CashMethod = 'bank_transfer' | 'phone_transfer';
type CashStatus = 'pending' | 'rejected' | 'settled' | 'all';
type CashDecision = 'settle' | 'reject';

const KEY_PATTERN = /^[A-Za-z0-9._:-]{8,200}$/;

function requiredId(value: unknown, label: string): string {
  const result = String(value ?? '').trim();
  if (!result || result.length > 200) throw new TypeError(`${label} is required.`);
  return result;
}

function positiveMinor(value: MinorUnitsInput, label: string): string {
  const amount = toMinorUnits(value);
  if (amount <= 0n) throw new RangeError(`${label} must be positive.`);
  if (amount > MAX_SIGNED_INT64) throw new RangeError(`${label} exceeds the supported signed 64-bit range.`);
  return amount.toString();
}

function idempotencyKey(value: unknown): string {
  const result = requiredId(value, 'Idempotency key');
  if (!KEY_PATTERN.test(result)) throw new TypeError('Idempotency key must be 8–200 safe characters.');
  return result;
}

function capture<T>(operation: () => Promise<T> | T): Promise<ServiceResult<T>> {
  return Promise.resolve().then(operation).then(
    value => ({ ok: true as const, value }),
    error => ({ ok: false as const, error: error instanceof Error ? error : new Error(String(error)) })
  );
}

/**
 * Application boundary for RIM's closed-loop virtual financial ledger.
 * Authorization is rechecked by PostgreSQL; client-side checks are usability
 * guards only and never grant financial permissions.
 *
 * The repository is a deliberately narrow adapter seam: its RPC payloads are
 * validated here, while authoritative authorization and ledger invariants
 * remain in PostgreSQL.
 */
export class FinancialCoreService {
  private readonly repository: FinancialRepository;
  private readonly getUser: UserResolver;

  constructor({ repository, getUser }: { repository?: FinancialRepository; getUser?: UserResolver } = {}) {
    if (!repository) throw new TypeError('Financial repository is required.');
    this.repository = repository;
    this.getUser = getUser ?? (() => null);
  }

  requireUser(): string {
    const user = this.getUser();
    if (!user?.id) throw new Error('Authentication is required.');
    return String(user.id);
  }

  getCurrencies(): Promise<ServiceResult<unknown>> {
    return capture(() => { this.requireUser(); return this.repository.getCurrencies(); });
  }

  getMyAccounts(): Promise<ServiceResult<unknown>> {
    return capture(() => { this.requireUser(); return this.repository.getMyAccounts(); });
  }

  getMyTransactions({ limit = 50 }: { limit?: number } = {}): Promise<ServiceResult<unknown>> {
    return capture(() => {
      this.requireUser();
      if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
        throw new RangeError('Transaction history limit must be between 1 and 100.');
      }
      return this.repository.getMyTransactions(limit);
    });
  }

  getMyHolds(): Promise<ServiceResult<unknown>> {
    return capture(() => { this.requireUser(); return this.repository.getMyHolds(); });
  }

  openWallet(currencyCode: string): Promise<ServiceResult<unknown>> {
    return capture(() => { this.requireUser(); return this.repository.openWallet(normalizeCurrencyCode(currencyCode)); });
  }

  transfer(input: {
    recipientUserId: string; currencyCode: string; amountMinorUnits: MinorUnitsInput; idempotencyKey: string;
  }): Promise<ServiceResult<unknown>> {
    return capture(() => {
      const actorId = this.requireUser();
      const recipient = requiredId(input.recipientUserId, 'Recipient user ID');
      if (recipient === actorId) throw new TypeError('Self-transfers are not allowed.');
      return this.repository.transfer({
        recipientUserId: recipient,
        currencyCode: normalizeCurrencyCode(input.currencyCode),
        amountMinorUnits: positiveMinor(input.amountMinorUnits, 'Transfer amount'),
        idempotencyKey: idempotencyKey(input.idempotencyKey)
      });
    });
  }

  createHold(input: {
    currencyCode: string; amountMinorUnits: MinorUnitsInput; idempotencyKey: string; expiresAt: string | number | Date;
  }): Promise<ServiceResult<unknown>> {
    return capture(() => {
      this.requireUser();
      const expiry = new Date(input.expiresAt instanceof Date ? input.expiresAt.getTime() : input.expiresAt);
      if (!Number.isFinite(expiry.getTime()) || expiry.getTime() <= Date.now()) {
        throw new RangeError('Hold expiry must be a future timestamp.');
      }
      return this.repository.createHold({
        currencyCode: normalizeCurrencyCode(input.currencyCode),
        amountMinorUnits: positiveMinor(input.amountMinorUnits, 'Hold amount'),
        idempotencyKey: idempotencyKey(input.idempotencyKey),
        expiresAt: expiry.toISOString()
      });
    });
  }

  releaseHold(holdId: string): Promise<ServiceResult<unknown>> {
    return capture(() => { this.requireUser(); return this.repository.releaseHold(requiredId(holdId, 'Hold ID')); });
  }

  createCurrency(input: CurrencyCreationInput): Promise<ServiceResult<unknown>> {
    return capture(() => {
      this.requireUser();
      const code = normalizeCurrencyCode(input.currencyCode);
      const label = requiredId(input.name, 'Currency name');
      const sign = requiredId(input.symbol, 'Currency symbol');
      const fractionDigits = input.fractionDigits ?? 2;
      if (label.length > 80 || sign.length > 12) throw new RangeError('Currency name or symbol is too long.');
      if (!Number.isInteger(fractionDigits) || fractionDigits < 0 || fractionDigits > 6) {
        throw new RangeError('Currency fraction digits must be between 0 and 6.');
      }
      const cap = input.maxSupplyMinorUnits == null ? null : positiveMinor(input.maxSupplyMinorUnits, 'Maximum supply');
      return this.repository.createCurrency({
        currencyCode: code, name: label, symbol: sign, fractionDigits, maxSupplyMinorUnits: cap
      });
    });
  }

  getMyIssuedCurrencies(): Promise<ServiceResult<unknown>> {
    return capture(() => { this.requireUser(); return this.repository.getMyIssuedCurrencies(); });
  }

  createMyCurrency(input: CurrencyCreationInput): Promise<ServiceResult<unknown>> {
    return capture(() => {
      this.requireUser();
      const code = normalizeCurrencyCode(input.currencyCode);
      if (['RUB', 'RUB-RIM', 'LUN', 'LUNA'].includes(code)) {
        throw new TypeError('Reserved platform currency codes cannot be privately issued.');
      }
      const label = requiredId(input.name, 'Currency name');
      const sign = requiredId(input.symbol, 'Currency symbol');
      const fractionDigits = input.fractionDigits ?? 2;
      if (label.length > 80 || sign.length > 12) throw new RangeError('Currency name or symbol is too long.');
      if (!Number.isInteger(fractionDigits) || fractionDigits < 0 || fractionDigits > 6) {
        throw new RangeError('Currency fraction digits must be between 0 and 6.');
      }
      const cap = input.maxSupplyMinorUnits == null ? null : positiveMinor(input.maxSupplyMinorUnits, 'Maximum supply');
      return this.repository.createMyCurrency({
        currencyCode: code, name: label, symbol: sign, fractionDigits, maxSupplyMinorUnits: cap
      });
    });
  }

  issueMyCurrency(input: {
    userId: string; currencyCode: string; amountMinorUnits: MinorUnitsInput; idempotencyKey: string;
  }): Promise<ServiceResult<unknown>> {
    return capture(() => {
      this.requireUser();
      return this.repository.issueMyCurrency({
        userId: requiredId(input.userId, 'Target user ID'),
        currencyCode: normalizeCurrencyCode(input.currencyCode),
        amountMinorUnits: positiveMinor(input.amountMinorUnits, 'Issuance amount'),
        idempotencyKey: idempotencyKey(input.idempotencyKey)
      });
    });
  }

  issueToUser(input: {
    userId: string; currencyCode: string; amountMinorUnits: MinorUnitsInput; idempotencyKey: string;
  }): Promise<ServiceResult<unknown>> {
    return capture(() => {
      this.requireUser();
      return this.repository.issueToUser({
        userId: requiredId(input.userId, 'Target user ID'),
        currencyCode: normalizeCurrencyCode(input.currencyCode),
        amountMinorUnits: positiveMinor(input.amountMinorUnits, 'Issuance amount'),
        idempotencyKey: idempotencyKey(input.idempotencyKey)
      });
    });
  }

  getPaymentInstructions(): Promise<ServiceResult<unknown>> {
    return capture(() => { this.requireUser(); return this.repository.getPaymentInstructions(); });
  }

  getMyCashRequests({ limit = 30 }: { limit?: number } = {}): Promise<ServiceResult<unknown>> {
    return capture(() => {
      this.requireUser();
      if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
        throw new RangeError('Cash request limit must be between 1 and 100.');
      }
      return this.repository.getMyCashRequests(limit);
    });
  }

  createCashRequest(input: {
    direction: CashDirection; currencyCode: string; amountMinorUnits: MinorUnitsInput;
    method: CashMethod; payoutDetails: string; idempotencyKey: string;
  }): Promise<ServiceResult<unknown>> {
    return capture(() => {
      this.requireUser();
      if (!['deposit', 'withdrawal'].includes(input.direction)) throw new TypeError('Invalid cash request direction.');
      if (!['bank_transfer', 'phone_transfer'].includes(input.method)) throw new TypeError('Choose a supported transfer method.');
      const details = requiredId(input.payoutDetails, 'Payment details');
      if (details.length > 200) throw new RangeError('Payment details are too long.');
      const requestedCurrency = normalizeCurrencyCode(input.currencyCode);
      if (!['RUB', 'RUB-RIM'].includes(requestedCurrency)) {
        throw new TypeError('External cash operations are available only in RUB.');
      }
      return this.repository.createCashRequest({
        direction: input.direction, currencyCode: 'RUB-RIM',
        amountMinorUnits: positiveMinor(input.amountMinorUnits, 'Cash request amount'),
        method: input.method, payoutDetails: details, idempotencyKey: idempotencyKey(input.idempotencyKey)
      });
    });
  }

  adminSetPaymentInstructions(input: {
    currencyCode: string; method: CashMethod; details: string; recipientLabel?: string;
  }): Promise<ServiceResult<unknown>> {
    return capture(() => {
      this.requireUser();
      const details = requiredId(input.details, 'Payment instructions');
      if (details.length > 1000) throw new RangeError('Payment instructions are too long.');
      const requestedCurrency = normalizeCurrencyCode(input.currencyCode);
      if (!['RUB', 'RUB-RIM'].includes(requestedCurrency)) {
        throw new TypeError('External payment instructions can be configured only for RUB.');
      }
      if (!['bank_transfer', 'phone_transfer'].includes(input.method)) {
        throw new TypeError('Choose a supported transfer method.');
      }
      return this.repository.adminSetPaymentInstructions({
        currencyCode: 'RUB-RIM', method: input.method, details,
        recipientLabel: requiredId(input.recipientLabel ?? 'RIM', 'Recipient label')
      });
    });
  }

  adminListCashRequests({ status = 'pending', limit = 100 }: {
    status?: CashStatus; limit?: number;
  } = {}): Promise<ServiceResult<unknown>> {
    return capture(() => {
      this.requireUser();
      if (!['pending', 'rejected', 'settled', 'all'].includes(status)) throw new TypeError('Invalid cash request status.');
      if (!Number.isInteger(limit) || limit < 1 || limit > 200) {
        throw new RangeError('Admin cash request limit must be between 1 and 200.');
      }
      return this.repository.adminListCashRequests({ status, limit });
    });
  }

  adminReviewCashRequest(input: {
    requestId: string; decision: CashDecision; adminNote?: string; externalReference?: string;
  }): Promise<ServiceResult<unknown>> {
    return capture(() => {
      this.requireUser();
      const requestId = requiredId(input.requestId, 'Request ID');
      const adminNote = input.adminNote ?? '';
      const externalReference = input.externalReference ?? '';
      if (!['settle', 'reject'].includes(input.decision)) throw new TypeError('Invalid cash request decision.');
      if (adminNote.length > 500 || externalReference.length > 120) throw new RangeError('Review details are too long.');
      return this.repository.adminReviewCashRequest({
        requestId, decision: input.decision, adminNote, externalReference
      });
    });
  }

  getMarkets(): Promise<ServiceResult<unknown>> {
    return capture(() => { this.requireUser(); return this.repository.getMarkets(); });
  }

  getOrderBook(marketId: string, { depth = 20 }: { depth?: number } = {}): Promise<ServiceResult<unknown>> {
    return capture(() => {
      this.requireUser();
      const id = requiredId(marketId, 'Market ID');
      if (!Number.isInteger(depth) || depth < 1 || depth > 50) throw new RangeError('Order-book depth must be between 1 and 50.');
      return this.repository.getOrderBook(id, depth);
    });
  }

  getMyOrders({ limit = 50 }: { limit?: number } = {}): Promise<ServiceResult<unknown>> {
    return capture(() => {
      this.requireUser();
      if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw new RangeError('Order history limit must be between 1 and 100.');
      return this.repository.getMyOrders(limit);
    });
  }

  placeLimitOrder(input: {
    marketId: string; side: OrderSide; limitPriceMinorUnits: MinorUnitsInput; quantityMinorUnits: MinorUnitsInput;
    idempotencyKey: string; expiresAt?: string | number | Date | null;
  }): Promise<ServiceResult<unknown>> {
    return capture(() => {
      this.requireUser();
      const market = requiredId(input.marketId, 'Market ID');
      if (input.side !== 'buy' && input.side !== 'sell') throw new TypeError('Order side must be buy or sell.');
      const price = positiveMinor(input.limitPriceMinorUnits, 'Limit price');
      const quantity = positiveMinor(input.quantityMinorUnits, 'Order quantity');
      const expiry = input.expiresAt == null ? null : new Date(input.expiresAt instanceof Date ? input.expiresAt.getTime() : input.expiresAt);
      if (expiry && (!Number.isFinite(expiry.getTime()) || expiry.getTime() <= Date.now()
          || expiry.getTime() > Date.now() + 30 * 86400000)) {
        throw new RangeError('Order expiry must be within the next 30 days.');
      }
      return this.repository.placeLimitOrder({
        marketId: market, side: input.side, limitPriceMinorUnits: price, quantityMinorUnits: quantity,
        idempotencyKey: idempotencyKey(input.idempotencyKey), expiresAt: expiry?.toISOString() ?? null
      });
    });
  }

  cancelOrder(orderId: string): Promise<ServiceResult<unknown>> {
    return capture(() => { this.requireUser(); return this.repository.cancelOrder(requiredId(orderId, 'Order ID')); });
  }

  createMarket(input: { baseCurrencyCode: string; quoteCurrencyCode: string }): Promise<ServiceResult<unknown>> {
    return capture(() => {
      this.requireUser();
      const base = normalizeCurrencyCode(input.baseCurrencyCode);
      const quote = normalizeCurrencyCode(input.quoteCurrencyCode);
      if (base === quote) throw new TypeError('A market must use two different currencies.');
      if (base === 'RUB' || base === 'RUB-RIM' || quote === 'RUB' || quote === 'RUB-RIM') {
        throw new TypeError('RUB and RUB-RIM are settlement currencies and cannot be traded on an exchange.');
      }
      return this.repository.createMarket({ baseCurrencyCode: base, quoteCurrencyCode: quote });
    });
  }
}
