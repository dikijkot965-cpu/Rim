import { normalizeCurrencyCode } from '../domain/money.js';

export type MarketplaceCategory =
  | 'electronics' | 'home' | 'clothing' | 'books' | 'stationery' | 'toys'
  | 'pets' | 'beauty' | 'groceries' | 'garden' | 'craft' | 'digital_goods';
export type SellerReviewStatus = 'active' | 'suspended';
export type ProductModerationStatus = 'active' | 'rejected';
export type DisputeReasonCode =
  | 'not_received' | 'damaged' | 'not_as_described' | 'wrong_item'
  | 'seller_unresponsive' | 'other';
export type DisputeDecision = 'refund_buyer' | 'release_to_seller';
export type MarketplaceMinorUnitInput = bigint | number | string;

export interface MarketplaceUser { readonly id: string; }
export interface RegisterSellerInput { readonly displayName: string; readonly about?: string; }
export interface CreateMarketplaceProductInput {
  readonly category: MarketplaceCategory;
  readonly name: string;
  readonly description: string;
  readonly brand?: string | null;
  readonly currencyCode: string;
  readonly priceMinorUnits: MarketplaceMinorUnitInput;
  readonly stockQuantity: number;
  readonly images: readonly string[];
  readonly attributes?: Readonly<Record<string, unknown>>;
  readonly ageRestriction?: number;
  readonly requiresAgeVerification?: boolean;
}
export interface ListMarketplaceProductsInput {
  readonly query?: string;
  readonly category?: MarketplaceCategory | null;
  readonly limit?: number;
  readonly offset?: number;
}
export interface ModerationListInput { readonly limit?: number; }
export interface ReviewSellerInput { readonly sellerId: string; readonly status: SellerReviewStatus; }
export interface ModerateProductInput {
  readonly productId: string;
  readonly status: ProductModerationStatus;
  readonly note?: string;
}
export interface PlaceMarketplaceOrderInput {
  readonly productId: string;
  readonly quantity: number;
  readonly idempotencyKey: string;
}
export interface ShipMarketplaceOrderInput {
  readonly orderId: string;
  readonly carrier: string;
  readonly trackingNumber: string;
  readonly trackingUrl?: string | null;
}
export interface OpenMarketplaceDisputeInput {
  readonly orderId: string;
  readonly reasonCode: DisputeReasonCode;
  readonly details: string;
}
export interface RespondToMarketplaceDisputeInput { readonly disputeId: string; readonly response: string; }
export interface ResolveMarketplaceDisputeInput {
  readonly disputeId: string;
  readonly decision: DisputeDecision;
  readonly note: string;
}
export interface CreateMarketplaceReviewInput {
  readonly orderId: string;
  readonly rating: number;
  readonly body?: string;
}
export interface ListMarketplaceReviewsInput {
  readonly productId: string;
  readonly limit?: number;
  readonly offset?: number;
}
export interface UpdateMarketplaceStockInput { readonly productId: string; readonly stockQuantity: number; }

export interface MarketplaceRepositoryPort {
  registerSeller(input: { displayName: string; about: string }): unknown | PromiseLike<unknown>;
  createProduct(input: {
    category: MarketplaceCategory; name: string; description: string; brand: string | null;
    currencyCode: string; priceMinorUnits: string; stockQuantity: number;
    images: string[]; attributes: Record<string, string>; ageRestriction: number;
    requiresAgeVerification: boolean;
  }): unknown | PromiseLike<unknown>;
  listProducts(input: { query: string; category: MarketplaceCategory | null; limit: number; offset: number }): unknown | PromiseLike<unknown>;
  listPendingSellers(limit: number): unknown | PromiseLike<unknown>;
  listPendingProducts(limit: number): unknown | PromiseLike<unknown>;
  reviewSeller(input: { sellerId: string; status: SellerReviewStatus }): unknown | PromiseLike<unknown>;
  moderateProduct(input: { productId: string; status: ProductModerationStatus; note: string }): unknown | PromiseLike<unknown>;
  placeOrder(input: PlaceMarketplaceOrderInput): unknown | PromiseLike<unknown>;
  shipOrder(input: { orderId: string; carrier: string; trackingNumber: string; trackingUrl: string | null }): unknown | PromiseLike<unknown>;
  completeOrder(orderId: string): unknown | PromiseLike<unknown>;
  cancelOrder(orderId: string): unknown | PromiseLike<unknown>;
  openDispute(input: OpenMarketplaceDisputeInput): unknown | PromiseLike<unknown>;
  respondToDispute(input: RespondToMarketplaceDisputeInput): unknown | PromiseLike<unknown>;
  listDisputes(limit: number): unknown | PromiseLike<unknown>;
  resolveDispute(input: ResolveMarketplaceDisputeInput): unknown | PromiseLike<unknown>;
  createReview(input: { orderId: string; rating: number; body: string }): unknown | PromiseLike<unknown>;
  listProductReviews(input: { productId: string; limit: number; offset: number }): unknown | PromiseLike<unknown>;
  listSellerProducts(limit: number): unknown | PromiseLike<unknown>;
  updateStock(input: UpdateMarketplaceStockInput): unknown | PromiseLike<unknown>;
  getSellerDashboard(): unknown | PromiseLike<unknown>;
  getMyOrders(limit: number): unknown | PromiseLike<unknown>;
}
export type MarketplaceServiceResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: Error };

const ID = /^[A-Za-z0-9._:-]{1,128}$/;
const IDEMPOTENCY = /^[A-Za-z0-9._:-]{8,160}$/;
const CATEGORIES: ReadonlySet<string> = new Set([
  'electronics','home','clothing','books','stationery','toys','pets',
  'beauty','groceries','garden','craft','digital_goods'
]);
const MAX_SIGNED_INT64 = 9223372036854775807n;

async function capture<T>(operation: () => T | PromiseLike<T>): Promise<MarketplaceServiceResult<Awaited<T>>> {
  try {
    return { ok: true, value: await operation() };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error : new Error(String(error)) };
  }
}

function requiredId(value: unknown, label: string): string {
  const result = String(value ?? '').trim();
  if (!ID.test(result)) throw new TypeError(label + ' is invalid.');
  return result;
}

function idempotencyKey(value: unknown): string {
  const result = String(value ?? '').trim();
  if (!IDEMPOTENCY.test(result)) throw new TypeError('Idempotency key must contain 8–160 safe characters.');
  return result;
}

/** Canonical decimal integer minor units only; do not delegate string grammar to BigInt. */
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

function safeImages(value: unknown): string[] {
  if (!Array.isArray(value) || value.length < 1 || value.length > 12) {
    throw new RangeError('A product must contain 1–12 images.');
  }
  return value.map(item => {
    let url: URL;
    try { url = new URL(String(item)); }
    catch { throw new TypeError('Product images must be valid HTTPS URLs.'); }
    if (url.protocol !== 'https:' || url.username || url.password) {
      throw new TypeError('Product images must be valid HTTPS URLs.');
    }
    return url.toString();
  });
}

function normalizeAttributes(value: unknown): Record<string, string> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new TypeError('Product attributes must be an object.');
  }
  const entries = Object.entries(value);
  if (entries.length > 40) throw new RangeError('A product may contain at most 40 characteristics.');
  const output: Record<string, string> = {};
  for (const [rawKey, rawValue] of entries) {
    const key = String(rawKey).trim();
    if (!key || key.length > 60 || ['__proto__', 'prototype', 'constructor'].includes(key)
        || !['string', 'number', 'boolean'].includes(typeof rawValue)
        || (typeof rawValue === 'number' && !Number.isFinite(rawValue))) {
      throw new TypeError('Invalid product characteristic.');
    }
    const normalized = String(rawValue);
    if (!normalized || normalized.length > 240) throw new RangeError('Product characteristic value is too long.');
    output[key] = normalized;
  }
  return output;
}

/** Authenticated application boundary; escrow, inventory and moderation remain server-authoritative. */
export class MarketplaceService {
  private readonly repository: MarketplaceRepositoryPort;
  private readonly getUser: () => MarketplaceUser | null | undefined;

  constructor({ repository, getUser }: { repository: MarketplaceRepositoryPort; getUser?: () => MarketplaceUser | null | undefined }) {
    if (!repository) throw new TypeError('Marketplace repository is required.');
    this.repository = repository;
    this.getUser = getUser ?? (() => null);
  }

  requireUser(): string {
    const user = this.getUser();
    if (!user?.id) throw new Error('Authentication is required.');
    return String(user.id);
  }

  registerSeller(input: RegisterSellerInput = {} as RegisterSellerInput): Promise<MarketplaceServiceResult<unknown>> {
    return capture(async () => {
      this.requireUser();
      const displayName = String(input.displayName ?? '').trim();
      const about = String(input.about ?? '');
      if (displayName.length < 2 || displayName.length > 100 || about.length > 2000) {
        throw new RangeError('Seller profile fields are outside supported limits.');
      }
      return this.repository.registerSeller({ displayName, about });
    });
  }

  createProduct(input: CreateMarketplaceProductInput = {} as CreateMarketplaceProductInput): Promise<MarketplaceServiceResult<unknown>> {
    return capture(async () => {
      this.requireUser();
      const category = String(input.category ?? '');
      if (!CATEGORIES.has(category)) throw new TypeError('Unsupported product category.');
      const name = String(input.name ?? '').trim();
      const description = String(input.description ?? '').trim();
      const brand = input.brand == null ? null : String(input.brand).trim() || null;
      if (name.length < 3 || name.length > 140 || description.length < 10 || description.length > 5000
          || (brand !== null && brand.length > 80)) {
        throw new RangeError('Product text fields are outside supported limits.');
      }
      if (!Number.isInteger(input.stockQuantity) || input.stockQuantity < 0 || input.stockQuantity > 1_000_000) {
        throw new RangeError('Invalid stock quantity.');
      }
      const ageRestriction = Number(input.ageRestriction ?? 0);
      if (!Number.isInteger(ageRestriction) || ageRestriction < 0 || ageRestriction > 21) {
        throw new RangeError('Invalid age restriction.');
      }
      if (input.requiresAgeVerification != null && typeof input.requiresAgeVerification !== 'boolean') {
        throw new TypeError('Age verification flag must be boolean.');
      }
      return this.repository.createProduct({
        category: category as MarketplaceCategory,
        name, description, brand,
        currencyCode: normalizeCurrencyCode(input.currencyCode),
        priceMinorUnits: positiveMinor(input.priceMinorUnits),
        stockQuantity: input.stockQuantity,
        images: safeImages(input.images),
        attributes: normalizeAttributes(input.attributes ?? {}),
        ageRestriction,
        requiresAgeVerification: input.requiresAgeVerification === true
      });
    });
  }

  listProducts({ query = '', category = null, limit = 30, offset = 0 }: ListMarketplaceProductsInput = {}): Promise<MarketplaceServiceResult<unknown>> {
    return capture(async () => {
      this.requireUser();
      if (category != null && !CATEGORIES.has(category)) throw new TypeError('Unsupported product category.');
      if (!Number.isInteger(limit) || limit < 1 || limit > 100 || !Number.isInteger(offset) || offset < 0 || offset > 10_000) {
        throw new RangeError('Invalid catalogue pagination.');
      }
      return this.repository.listProducts({ query: String(query).trim().slice(0, 80), category, limit, offset });
    });
  }

  listPendingSellers({ limit = 50 }: ModerationListInput = {}): Promise<MarketplaceServiceResult<unknown>> {
    return capture(async () => {
      this.requireUser();
      if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw new RangeError('Moderation limit must be between 1 and 100.');
      return this.repository.listPendingSellers(limit);
    });
  }

  listPendingProducts({ limit = 50 }: ModerationListInput = {}): Promise<MarketplaceServiceResult<unknown>> {
    return capture(async () => {
      this.requireUser();
      if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw new RangeError('Moderation limit must be between 1 and 100.');
      return this.repository.listPendingProducts(limit);
    });
  }

  reviewSeller(input: ReviewSellerInput = {} as ReviewSellerInput): Promise<MarketplaceServiceResult<unknown>> {
    return capture(async () => {
      this.requireUser();
      const sellerId = requiredId(input.sellerId, 'Seller ID');
      if (!['active', 'suspended'].includes(input.status)) throw new TypeError('Invalid seller review status.');
      return this.repository.reviewSeller({ sellerId, status: input.status });
    });
  }

  moderateProduct(input: ModerateProductInput = {} as ModerateProductInput): Promise<MarketplaceServiceResult<unknown>> {
    return capture(async () => {
      this.requireUser();
      const productId = requiredId(input.productId, 'Product ID');
      const note = String(input.note ?? '');
      if (!['active', 'rejected'].includes(input.status) || note.length > 500) {
        throw new TypeError('Invalid product moderation decision.');
      }
      return this.repository.moderateProduct({ productId, status: input.status, note });
    });
  }

  placeOrder(input: PlaceMarketplaceOrderInput = {} as PlaceMarketplaceOrderInput): Promise<MarketplaceServiceResult<unknown>> {
    return capture(async () => {
      this.requireUser();
      const productId = requiredId(input.productId, 'Product ID');
      if (!Number.isInteger(input.quantity) || input.quantity < 1 || input.quantity > 10_000) {
        throw new RangeError('Order quantity must be between 1 and 10000.');
      }
      return this.repository.placeOrder({ productId, quantity: input.quantity, idempotencyKey: idempotencyKey(input.idempotencyKey) });
    });
  }

  shipOrder(input: ShipMarketplaceOrderInput = {} as ShipMarketplaceOrderInput): Promise<MarketplaceServiceResult<unknown>> {
    return capture(async () => {
      this.requireUser();
      const orderId = requiredId(input.orderId, 'Order ID');
      const carrier = String(input.carrier ?? '').trim();
      const trackingNumber = String(input.trackingNumber ?? '').trim();
      const rawUrl = String(input.trackingUrl ?? '').trim();
      if (carrier.length < 2 || carrier.length > 80 || trackingNumber.length < 3 || trackingNumber.length > 120) {
        throw new RangeError('Carrier must contain 2–80 characters and tracking number 3–120 characters.');
      }
      let trackingUrl: string | null = null;
      if (rawUrl) {
        let parsed: URL;
        try { parsed = new URL(rawUrl); }
        catch { throw new TypeError('Tracking URL must be a valid HTTPS URL.'); }
        if (parsed.protocol !== 'https:' || parsed.username || parsed.password) {
          throw new TypeError('Tracking URL must be HTTPS and cannot contain credentials.');
        }
        trackingUrl = parsed.toString();
      }
      return this.repository.shipOrder({ orderId, carrier, trackingNumber, trackingUrl });
    });
  }

  completeOrder(value: string): Promise<MarketplaceServiceResult<unknown>> {
    return capture(async () => { this.requireUser(); return this.repository.completeOrder(requiredId(value, 'Order ID')); });
  }

  cancelOrder(value: string): Promise<MarketplaceServiceResult<unknown>> {
    return capture(async () => { this.requireUser(); return this.repository.cancelOrder(requiredId(value, 'Order ID')); });
  }

  openDispute(input: OpenMarketplaceDisputeInput = {} as OpenMarketplaceDisputeInput): Promise<MarketplaceServiceResult<unknown>> {
    return capture(async () => {
      this.requireUser();
      const orderId = requiredId(input.orderId, 'Order ID');
      if (!['not_received','damaged','not_as_described','wrong_item','seller_unresponsive','other'].includes(input.reasonCode)) {
        throw new TypeError('Invalid dispute reason.');
      }
      const details = String(input.details ?? '').trim();
      if (details.length < 10 || details.length > 3000) throw new RangeError('Dispute details must contain 10–3000 characters.');
      return this.repository.openDispute({ orderId, reasonCode: input.reasonCode, details });
    });
  }

  respondToDispute(input: RespondToMarketplaceDisputeInput = {} as RespondToMarketplaceDisputeInput): Promise<MarketplaceServiceResult<unknown>> {
    return capture(async () => {
      this.requireUser();
      const disputeId = requiredId(input.disputeId, 'Dispute ID');
      const response = String(input.response ?? '').trim();
      if (response.length < 5 || response.length > 3000) throw new RangeError('Seller response must contain 5–3000 characters.');
      return this.repository.respondToDispute({ disputeId, response });
    });
  }

  listDisputes({ limit = 50 }: ModerationListInput = {}): Promise<MarketplaceServiceResult<unknown>> {
    return capture(async () => {
      this.requireUser();
      if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw new RangeError('Dispute limit must be between 1 and 100.');
      return this.repository.listDisputes(limit);
    });
  }

  resolveDispute(input: ResolveMarketplaceDisputeInput = {} as ResolveMarketplaceDisputeInput): Promise<MarketplaceServiceResult<unknown>> {
    return capture(async () => {
      this.requireUser();
      const disputeId = requiredId(input.disputeId, 'Dispute ID');
      const note = String(input.note ?? '').trim();
      if (!['refund_buyer', 'release_to_seller'].includes(input.decision)) throw new TypeError('Invalid dispute decision.');
      if (note.length < 5 || note.length > 1000) throw new RangeError('Resolution note must contain 5–1000 characters.');
      return this.repository.resolveDispute({ disputeId, decision: input.decision, note });
    });
  }

  createReview(input: CreateMarketplaceReviewInput = {} as CreateMarketplaceReviewInput): Promise<MarketplaceServiceResult<unknown>> {
    return capture(async () => {
      this.requireUser();
      const orderId = requiredId(input.orderId, 'Order ID');
      const body = String(input.body ?? '');
      if (!Number.isInteger(input.rating) || input.rating < 1 || input.rating > 5 || body.length > 2000) {
        throw new RangeError('Invalid review.');
      }
      return this.repository.createReview({ orderId, rating: input.rating, body });
    });
  }

  listProductReviews({ productId, limit = 20, offset = 0 }: ListMarketplaceReviewsInput): Promise<MarketplaceServiceResult<unknown>> {
    return capture(async () => {
      this.requireUser();
      const id = requiredId(productId, 'Product ID');
      if (!Number.isInteger(limit) || limit < 1 || limit > 50 || !Number.isInteger(offset) || offset < 0 || offset > 5000) {
        throw new RangeError('Invalid review pagination.');
      }
      return this.repository.listProductReviews({ productId: id, limit, offset });
    });
  }

  listSellerProducts({ limit = 50 }: ModerationListInput = {}): Promise<MarketplaceServiceResult<unknown>> {
    return capture(async () => {
      this.requireUser();
      if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw new RangeError('Seller product limit must be between 1 and 100.');
      return this.repository.listSellerProducts(limit);
    });
  }

  updateStock(input: UpdateMarketplaceStockInput = {} as UpdateMarketplaceStockInput): Promise<MarketplaceServiceResult<unknown>> {
    return capture(async () => {
      this.requireUser();
      const productId = requiredId(input.productId, 'Product ID');
      if (!Number.isInteger(input.stockQuantity) || input.stockQuantity < 0 || input.stockQuantity > 1_000_000) {
        throw new RangeError('Stock quantity must be an integer between 0 and 1000000.');
      }
      return this.repository.updateStock({ productId, stockQuantity: input.stockQuantity });
    });
  }

  getSellerDashboard(): Promise<MarketplaceServiceResult<unknown>> {
    return capture(async () => { this.requireUser(); return this.repository.getSellerDashboard(); });
  }

  getMyOrders({ limit = 50 }: ModerationListInput = {}): Promise<MarketplaceServiceResult<unknown>> {
    return capture(async () => {
      this.requireUser();
      if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw new RangeError('Order limit must be between 1 and 100.');
      return this.repository.getMyOrders(limit);
    });
  }
}
