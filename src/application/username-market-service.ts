import { normalizeCurrencyCode } from '../domain/money.js';

const HANDLE = /^[a-z0-9_]{3,24}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const IDEMPOTENCY = /^[A-Za-z0-9._:-]{8,160}$/;
const MAX_SIGNED_INT64 = 9223372036854775807n;

export interface UsernameMarketUser { readonly id: string; }
export interface ListUsernameListingsInput {
  readonly query?: string;
  readonly currencyCode?: string | null;
  readonly limit?: number;
}
export interface ListMyUsernameListingsInput { readonly limit?: number; }
export type UsernameMarketMinorInput = bigint | number | string;
export interface CreateUsernameMarketListingInput {
  readonly handle: string;
  readonly replacementHandle: string;
  readonly priceMinorUnits: UsernameMarketMinorInput;
  readonly currencyCode: string;
}
export interface AdminListUnclaimedUsernameInput {
  readonly handle: string;
  readonly priceMinorUnits: UsernameMarketMinorInput;
  readonly currencyCode: string;
}
export interface BuyUsernameListingInput {
  readonly listingId: string;
  readonly idempotencyKey: string;
}
export interface UsernameMarketRepositoryPort {
  listListings(input: { query: string | null; currencyCode: string | null; limit: number }): unknown | PromiseLike<unknown>;
  listMyListings(limit: number): unknown | PromiseLike<unknown>;
  canAdmin(): unknown | PromiseLike<unknown>;
  createListing(input: { handle: string; replacementHandle: string; priceMinorUnits: string; currencyCode: string }): unknown | PromiseLike<unknown>;
  adminListUnclaimed(input: { handle: string; priceMinorUnits: string; currencyCode: string }): unknown | PromiseLike<unknown>;
  buy(input: BuyUsernameListingInput): unknown | PromiseLike<unknown>;
  cancelListing(listingId: string): unknown | PromiseLike<unknown>;
}
export type UsernameMarketResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: Error };

async function capture<T>(operation: () => T | PromiseLike<T>): Promise<UsernameMarketResult<Awaited<T>>> {
  try {
    return { ok: true, value: await operation() };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error : new Error(String(error)) };
  }
}

function normalizeHandle(value: unknown, label: string): string {
  const result = String(value ?? '').trim().replace(/^@/, '').toLowerCase();
  if (!HANDLE.test(result)) throw new TypeError(label + ' must be 3–24 lowercase letters, digits or underscores.');
  return result;
}

/** Accept only canonical decimal integer strings; BigInt's broader parser accepts hex and signed forms. */
function positiveMinor(value: unknown): string {
  let amount: bigint;
  if (typeof value === 'bigint') {
    amount = value;
  } else if (typeof value === 'number' && Number.isSafeInteger(value)) {
    amount = BigInt(value);
  } else if (typeof value === 'string' && /^(0|[1-9]\\d*)$/.test(value)) {
    amount = BigInt(value);
  } else {
    throw new TypeError('Price must be integer minor units.');
  }
  if (amount <= 0n || amount > MAX_SIGNED_INT64) throw new RangeError('Price is outside the supported range.');
  return amount.toString();
}

function listingId(value: unknown): string {
  const result = String(value ?? '').trim();
  if (!UUID.test(result)) throw new TypeError('Listing ID must be a UUID.');
  return result;
}

function idempotencyKey(value: unknown): string {
  const result = String(value ?? '').trim();
  if (!IDEMPOTENCY.test(result)) throw new TypeError('Idempotency key must contain 8–160 safe characters.');
  return result;
}

export class UsernameMarketService {
  private readonly repository: UsernameMarketRepositoryPort;
  private readonly getUser: () => UsernameMarketUser | null | undefined;

  constructor({ repository, getUser }: { repository: UsernameMarketRepositoryPort; getUser?: () => UsernameMarketUser | null | undefined }) {
    if (!repository) throw new TypeError('Username market repository is required.');
    this.repository = repository;
    this.getUser = getUser ?? (() => null);
  }

  requireUser(): string {
    const user = this.getUser();
    if (!user?.id) throw new Error('Authentication is required.');
    return String(user.id);
  }

  listListings({ query = '', currencyCode = null, limit = 50 }: ListUsernameListingsInput = {}): Promise<UsernameMarketResult<unknown>> {
    return capture(async () => {
      this.requireUser();
      if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw new RangeError('Listing limit must be between 1 and 100.');
      const normalizedQuery = String(query ?? '').trim().replace(/^@/, '').toLowerCase();
      if (normalizedQuery.length > 24) throw new RangeError('Username search is too long.');
      return this.repository.listListings({
        query: normalizedQuery || null,
        currencyCode: currencyCode ? normalizeCurrencyCode(currencyCode) : null,
        limit
      });
    });
  }

  listMyListings({ limit = 50 }: ListMyUsernameListingsInput = {}): Promise<UsernameMarketResult<unknown>> {
    return capture(async () => {
      this.requireUser();
      if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw new RangeError('Listing limit must be between 1 and 100.');
      return this.repository.listMyListings(limit);
    });
  }

  canAdmin(): Promise<UsernameMarketResult<boolean>> {
    return capture(async () => {
      this.requireUser();
      return Boolean(await this.repository.canAdmin());
    });
  }

  createListing(input: CreateUsernameMarketListingInput = {} as CreateUsernameMarketListingInput): Promise<UsernameMarketResult<unknown>> {
    return capture(async () => {
      this.requireUser();
      const current = normalizeHandle(input.handle, 'Current username');
      const replacement = normalizeHandle(input.replacementHandle, 'Replacement username');
      if (current === replacement) throw new TypeError('Replacement username must be different.');
      return this.repository.createListing({
        handle: current,
        replacementHandle: replacement,
        priceMinorUnits: positiveMinor(input.priceMinorUnits),
        currencyCode: normalizeCurrencyCode(input.currencyCode)
      });
    });
  }

  adminListUnclaimed(input: AdminListUnclaimedUsernameInput = {} as AdminListUnclaimedUsernameInput): Promise<UsernameMarketResult<unknown>> {
    return capture(async () => {
      this.requireUser();
      return this.repository.adminListUnclaimed({
        handle: normalizeHandle(input.handle, 'Username'),
        priceMinorUnits: positiveMinor(input.priceMinorUnits),
        currencyCode: normalizeCurrencyCode(input.currencyCode)
      });
    });
  }

  buy(input: BuyUsernameListingInput = {} as BuyUsernameListingInput): Promise<UsernameMarketResult<unknown>> {
    return capture(async () => {
      this.requireUser();
      return this.repository.buy({
        listingId: listingId(input.listingId),
        idempotencyKey: idempotencyKey(input.idempotencyKey)
      });
    });
  }

  cancelListing(value: string): Promise<UsernameMarketResult<unknown>> {
    return capture(async () => {
      this.requireUser();
      return this.repository.cancelListing(listingId(value));
    });
  }
}
