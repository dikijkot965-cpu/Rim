import { MAX_SIGNED_INT64, normalizeCurrencyCode, toExactInteger } from '../domain/money.js';

export type SecurityOrderSide = 'buy' | 'sell';
export type SecurityInstrumentType = 'equity' | 'bond';
export type SecurityCouponPeriodDays = 30 | 90 | 180 | 365;
export type SecurityMinorInput = bigint | number | string;

export interface SecurityAuthenticatedUser { readonly id: string; }
export interface SecurityMarketListOptions { readonly limit?: number; }
export interface SecuritySnapshotOptions { readonly depth?: number; }
export interface SecurityLimitOrderInput {
  readonly marketId: string;
  readonly side: SecurityOrderSide;
  readonly limitPriceMinorUnits: SecurityMinorInput;
  readonly quantityUnits: SecurityMinorInput;
  readonly idempotencyKey: string;
  readonly expiresAt?: Date | string | null;
}
export interface SecurityIssueInstrumentInput {
  readonly channelId: string;
  readonly instrumentType: SecurityInstrumentType;
  readonly symbol: string;
  readonly name: string;
  readonly description?: string;
  readonly currencyCode: string;
  readonly totalUnits: SecurityMinorInput;
  readonly initialPriceMinorUnits: SecurityMinorInput;
  readonly parValueMinorUnits?: SecurityMinorInput | null;
  readonly couponRateBps?: number | null;
  readonly couponPeriodDays?: SecurityCouponPeriodDays | null;
  readonly maturityAt?: Date | string | null;
  readonly idempotencyKey: string;
}
export interface SecurityIssueInstrumentCommand {
  readonly channelId: string;
  readonly instrumentType: SecurityInstrumentType;
  readonly symbol: string;
  readonly name: string;
  readonly description: string;
  readonly currencyCode: string;
  readonly totalUnits: string;
  readonly initialPriceMinorUnits: string;
  readonly parValueMinorUnits: string | null;
  readonly couponRateBps: number | null;
  readonly couponPeriodDays: number | null;
  readonly maturityAt: string | null;
  readonly idempotencyKey: string;
}
export interface SecurityLimitOrderCommand {
  readonly marketId: string;
  readonly side: SecurityOrderSide;
  readonly limitPriceMinorUnits: string;
  readonly quantityUnits: string;
  readonly idempotencyKey: string;
  readonly expiresAt: string | null;
}
export interface ChannelSecuritiesRepositoryPort {
  getMarkets(): unknown | PromiseLike<unknown>;
  getMyChannels(): unknown | PromiseLike<unknown>;
  getMarketSnapshot(marketId: string, depth: number): unknown | PromiseLike<unknown>;
  getMyPositions(limit: number): unknown | PromiseLike<unknown>;
  getMyOrders(limit: number): unknown | PromiseLike<unknown>;
  getMyBondCashflows(limit: number): unknown | PromiseLike<unknown>;
  listAdminBondObligations(limit: number): unknown | PromiseLike<unknown>;
  processBondObligations(limit: number): unknown | PromiseLike<unknown>;
  issueInstrument(input: SecurityIssueInstrumentCommand): unknown | PromiseLike<unknown>;
  placeLimitOrder(input: SecurityLimitOrderCommand): unknown | PromiseLike<unknown>;
  subscribeToQuotes(marketId: string, onTick: (tick: unknown | null) => void): () => unknown;
  cancelOrder(orderId: string): unknown | PromiseLike<unknown>;
}
export type ChannelSecuritiesResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: Error };

const KEY_PATTERN = /^[A-Za-z0-9._:-]{8,160}$/;
const ID_PATTERN = /^[A-Za-z0-9._:-]{1,200}$/;
const MAX_UNITS = 1_000_000_000_000n;

async function capture<T>(operation: () => T | PromiseLike<T>): Promise<ChannelSecuritiesResult<Awaited<T>>> {
  try { return { ok: true, value: await operation() }; }
  catch (error) { return { ok: false, error: error instanceof Error ? error : new Error(String(error)) }; }
}

function requiredId(value: unknown, label: string): string {
  const id = String(value ?? '').trim();
  if (!ID_PATTERN.test(id)) throw new TypeError(label + ' is required.');
  return id;
}

function idempotencyKey(value: unknown): string {
  const result = String(value ?? '').trim();
  if (!KEY_PATTERN.test(result)) throw new TypeError('Idempotency key must contain 8–160 safe characters.');
  return result;
}

function positiveUnits(value: unknown, label: string): string {
  let units: bigint;
  try { units = toExactInteger(value as SecurityMinorInput, label); }
  catch { throw new TypeError(label + ' must be a canonical integer.'); }
  if (units <= 0n || units > MAX_UNITS) throw new RangeError(label + ' is outside the supported range.');
  return units.toString();
}

function positiveMinor(value: unknown, label: string): string {
  let amount: bigint;
  try { amount = toExactInteger(value as SecurityMinorInput, label); }
  catch { throw new TypeError(label + ' must be a canonical integer.'); }
  if (amount <= 0n) throw new RangeError(label + ' must be positive.');
  if (amount > MAX_SIGNED_INT64) throw new RangeError(label + ' exceeds the supported signed 64-bit range.');
  return amount.toString();
}

/** Reject impossible calendar dates instead of accepting JavaScript's rollover normalization. */
function strictDate(value: Date | string, label: string): Date {
  if (value instanceof Date) {
    if (!Number.isFinite(value.getTime())) throw new TypeError(label + ' must be a valid date.');
    return new Date(value.getTime());
  }
  const input = String(value ?? '');
  const match = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}):(\d{2})(?:\.\d{1,3})?(Z|[+-]\d{2}:\d{2}))?$/.exec(input);
  if (!match) throw new TypeError(label + ' must be a valid ISO date.');
  const year = Number(match[1]), month = Number(match[2]), day = Number(match[3]);
  const hour = Number(match[4] ?? 0), minute = Number(match[5] ?? 0), second = Number(match[6] ?? 0);
  const calendar = new Date(0);
  calendar.setUTCFullYear(year, month - 1, day);
  calendar.setUTCHours(hour, minute, second, 0);
  if (calendar.getUTCFullYear() !== year || calendar.getUTCMonth() !== month - 1
      || calendar.getUTCDate() !== day || calendar.getUTCHours() !== hour
      || calendar.getUTCMinutes() !== minute || calendar.getUTCSeconds() !== second) {
    throw new TypeError(label + ' must be a valid ISO date.');
  }
  const parsed = new Date(input);
  if (!Number.isFinite(parsed.getTime())) throw new TypeError(label + ' must be a valid ISO date.');
  return parsed;
}

/** Authenticated application boundary for channel equity and bond trading. */
export class ChannelSecuritiesService {
  private readonly repository: ChannelSecuritiesRepositoryPort;
  private readonly getUser: () => SecurityAuthenticatedUser | null | undefined;

  constructor({ repository, getUser }: {
    readonly repository: ChannelSecuritiesRepositoryPort;
    readonly getUser?: () => SecurityAuthenticatedUser | null | undefined;
  }) {
    if (!repository) throw new TypeError('Securities repository is required.');
    this.repository = repository;
    this.getUser = getUser ?? (() => null);
  }

  requireUser(): string {
    const user = this.getUser();
    if (!user?.id) throw new Error('Authentication is required.');
    return String(user.id);
  }

  getMarkets(): Promise<ChannelSecuritiesResult<unknown>> {
    return capture(async () => { this.requireUser(); return this.repository.getMarkets(); });
  }

  getMyChannels(): Promise<ChannelSecuritiesResult<unknown>> {
    return capture(async () => { this.requireUser(); return this.repository.getMyChannels(); });
  }

  getMarketSnapshot(marketId: string, { depth = 20 }: SecuritySnapshotOptions = {}): Promise<ChannelSecuritiesResult<unknown>> {
    return capture(async () => {
      this.requireUser();
      const id = requiredId(marketId, 'Market ID');
      if (!Number.isInteger(depth) || depth < 1 || depth > 50) throw new RangeError('Order-book depth must be between 1 and 50.');
      return this.repository.getMarketSnapshot(id, depth);
    });
  }

  getMyPositions({ limit = 50 }: SecurityMarketListOptions = {}): Promise<ChannelSecuritiesResult<unknown>> {
    return capture(async () => {
      this.requireUser();
      if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw new RangeError('Position limit must be between 1 and 100.');
      return this.repository.getMyPositions(limit);
    });
  }

  getMyOrders({ limit = 50 }: SecurityMarketListOptions = {}): Promise<ChannelSecuritiesResult<unknown>> {
    return capture(async () => {
      this.requireUser();
      if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw new RangeError('Order limit must be between 1 and 100.');
      return this.repository.getMyOrders(limit);
    });
  }

  getMyBondCashflows({ limit = 50 }: SecurityMarketListOptions = {}): Promise<ChannelSecuritiesResult<unknown>> {
    return capture(async () => {
      this.requireUser();
      if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw new RangeError('Cashflow limit must be between 1 and 100.');
      return this.repository.getMyBondCashflows(limit);
    });
  }

  listAdminBondObligations({ limit = 100 }: SecurityMarketListOptions = {}): Promise<ChannelSecuritiesResult<unknown>> {
    return capture(async () => {
      this.requireUser();
      if (!Number.isInteger(limit) || limit < 1 || limit > 200) throw new RangeError('Obligation limit must be between 1 and 200.');
      return this.repository.listAdminBondObligations(limit);
    });
  }

  processBondObligations({ limit = 50 }: SecurityMarketListOptions = {}): Promise<ChannelSecuritiesResult<unknown>> {
    return capture(async () => {
      this.requireUser();
      if (!Number.isInteger(limit) || limit < 1 || limit > 200) throw new RangeError('Processing limit must be between 1 and 200.');
      return this.repository.processBondObligations(limit);
    });
  }

  issueInstrument(input: SecurityIssueInstrumentInput = {} as SecurityIssueInstrumentInput): Promise<ChannelSecuritiesResult<unknown>> {
    return capture(async () => {
      this.requireUser();
      const channelId = requiredId(input.channelId, 'Channel ID');
      const type = String(input.instrumentType ?? '');
      if (type !== 'equity' && type !== 'bond') throw new TypeError('Instrument type must be equity or bond.');
      const symbol = String(input.symbol ?? '').trim().toUpperCase();
      if (!/^[A-Z][A-Z0-9._-]{1,14}$/.test(symbol)) throw new TypeError('Ticker must contain 2–15 uppercase letters, digits or ._- characters.');
      const name = String(input.name ?? '').trim();
      if (name.length < 2 || name.length > 100) throw new RangeError('Instrument name must contain 2–100 characters.');
      const description = String(input.description ?? '');
      if (description.length > 4000) throw new RangeError('Instrument description cannot exceed 4000 characters.');
      const currencyCode = normalizeCurrencyCode(input.currencyCode);
      const totalUnits = positiveUnits(input.totalUnits, 'Total units');
      const initialPriceMinorUnits = positiveMinor(input.initialPriceMinorUnits, 'Initial price');
      const parValueMinorUnits = input.parValueMinorUnits == null ? null : positiveMinor(input.parValueMinorUnits, 'Par value');
      let couponRateBps: number | null = null;
      let couponPeriodDays: number | null = null;
      let maturityAt: string | null = null;
      if (type === 'bond') {
        couponRateBps = input.couponRateBps ?? NaN;
        couponPeriodDays = input.couponPeriodDays ?? NaN;
        if (!Number.isInteger(couponRateBps) || couponRateBps < 1 || couponRateBps > 50_000) {
          throw new RangeError('Bond coupon rate must be 1–50000 basis points.');
        }
        if (![30, 90, 180, 365].includes(couponPeriodDays)) throw new RangeError('Unsupported bond coupon period.');
        if (!parValueMinorUnits) throw new TypeError('Bond face value is required.');
        const date = strictDate(input.maturityAt ?? '', 'Bond maturity');
        if (date.getTime() <= Date.now()) throw new RangeError('Bond maturity must be in the future.');
        maturityAt = date.toISOString();
      } else if (input.couponRateBps != null || input.couponPeriodDays != null || input.maturityAt != null) {
        throw new TypeError('Equity instruments cannot contain bond coupon terms.');
      }
      return this.repository.issueInstrument({
        channelId, instrumentType: type, symbol, name, description, currencyCode, totalUnits,
        initialPriceMinorUnits, parValueMinorUnits, couponRateBps, couponPeriodDays,
        maturityAt, idempotencyKey: idempotencyKey(input.idempotencyKey)
      });
    });
  }

  placeLimitOrder(input: SecurityLimitOrderInput = {} as SecurityLimitOrderInput): Promise<ChannelSecuritiesResult<unknown>> {
    return capture(async () => {
      this.requireUser();
      const marketId = requiredId(input.marketId, 'Market ID');
      if (input.side !== 'buy' && input.side !== 'sell') throw new TypeError('Order side must be buy or sell.');
      const limitPriceMinorUnits = positiveMinor(input.limitPriceMinorUnits, 'Limit price');
      const quantityUnits = positiveUnits(input.quantityUnits, 'Order quantity');
      const expiresAt = input.expiresAt == null ? null : strictDate(input.expiresAt, 'Order expiry');
      const now = Date.now();
      if (expiresAt && (!Number.isFinite(expiresAt.getTime()) || expiresAt.getTime() <= now || expiresAt.getTime() > now + 30 * 86_400_000)) {
        throw new RangeError('Order expiry must be within the next 30 days.');
      }
      return this.repository.placeLimitOrder({
        marketId, side: input.side, limitPriceMinorUnits, quantityUnits,
        idempotencyKey: idempotencyKey(input.idempotencyKey), expiresAt: expiresAt?.toISOString() ?? null
      });
    });
  }

  subscribeToQuotes(marketId: string, onTick: (tick: unknown | null) => void): () => unknown {
    this.requireUser();
    return this.repository.subscribeToQuotes(requiredId(marketId, 'Market ID'), onTick);
  }

  cancelOrder(orderId: string): Promise<ChannelSecuritiesResult<unknown>> {
    return capture(async () => { this.requireUser(); return this.repository.cancelOrder(requiredId(orderId, 'Order ID')); });
  }
}
