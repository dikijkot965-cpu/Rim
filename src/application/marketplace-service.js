import { normalizeCurrencyCode } from "../domain/money.js";
const ID = /^[A-Za-z0-9._:-]{1,128}$/;
const IDEMPOTENCY = /^[A-Za-z0-9._:-]{8,160}$/;
const CATEGORIES = /* @__PURE__ */ new Set([
  "electronics",
  "home",
  "clothing",
  "books",
  "stationery",
  "toys",
  "pets",
  "beauty",
  "groceries",
  "garden",
  "craft",
  "digital_goods"
]);
const MAX_SIGNED_INT64 = 9223372036854775807n;
async function capture(operation) {
  try {
    return { ok: true, value: await operation() };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error : new Error(String(error)) };
  }
}
function requiredId(value, label) {
  const result = String(value ?? "").trim();
  if (!ID.test(result)) throw new TypeError(label + " is invalid.");
  return result;
}
function idempotencyKey(value) {
  const result = String(value ?? "").trim();
  if (!IDEMPOTENCY.test(result)) throw new TypeError("Idempotency key must contain 8\u2013160 safe characters.");
  return result;
}
function positiveMinor(value) {
  let amount;
  if (typeof value === "bigint") {
    amount = value;
  } else if (typeof value === "number" && Number.isSafeInteger(value)) {
    amount = BigInt(value);
  } else if (typeof value === "string" && /^(0|[1-9]\\d*)$/.test(value)) {
    amount = BigInt(value);
  } else {
    throw new TypeError("Price must be integer minor units.");
  }
  if (amount <= 0n || amount > MAX_SIGNED_INT64) throw new RangeError("Price is outside the supported range.");
  return amount.toString();
}
function safeImages(value) {
  if (!Array.isArray(value) || value.length < 1 || value.length > 12) {
    throw new RangeError("A product must contain 1\u201312 images.");
  }
  return value.map((item) => {
    let url;
    try {
      url = new URL(String(item));
    } catch {
      throw new TypeError("Product images must be valid HTTPS URLs.");
    }
    if (url.protocol !== "https:" || url.username || url.password) {
      throw new TypeError("Product images must be valid HTTPS URLs.");
    }
    return url.toString();
  });
}
function normalizeAttributes(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new TypeError("Product attributes must be an object.");
  }
  const entries = Object.entries(value);
  if (entries.length > 40) throw new RangeError("A product may contain at most 40 characteristics.");
  const output = {};
  for (const [rawKey, rawValue] of entries) {
    const key = String(rawKey).trim();
    if (!key || key.length > 60 || ["__proto__", "prototype", "constructor"].includes(key) || !["string", "number", "boolean"].includes(typeof rawValue) || typeof rawValue === "number" && !Number.isFinite(rawValue)) {
      throw new TypeError("Invalid product characteristic.");
    }
    const normalized = String(rawValue);
    if (!normalized || normalized.length > 240) throw new RangeError("Product characteristic value is too long.");
    output[key] = normalized;
  }
  return output;
}
class MarketplaceService {
  repository;
  getUser;
  constructor({ repository, getUser }) {
    if (!repository) throw new TypeError("Marketplace repository is required.");
    this.repository = repository;
    this.getUser = getUser ?? (() => null);
  }
  requireUser() {
    const user = this.getUser();
    if (!user?.id) throw new Error("Authentication is required.");
    return String(user.id);
  }
  registerSeller(input = {}) {
    return capture(async () => {
      this.requireUser();
      const displayName = String(input.displayName ?? "").trim();
      const about = String(input.about ?? "");
      if (displayName.length < 2 || displayName.length > 100 || about.length > 2e3) {
        throw new RangeError("Seller profile fields are outside supported limits.");
      }
      return this.repository.registerSeller({ displayName, about });
    });
  }
  createProduct(input = {}) {
    return capture(async () => {
      this.requireUser();
      const category = String(input.category ?? "");
      if (!CATEGORIES.has(category)) throw new TypeError("Unsupported product category.");
      const name = String(input.name ?? "").trim();
      const description = String(input.description ?? "").trim();
      const brand = input.brand == null ? null : String(input.brand).trim() || null;
      if (name.length < 3 || name.length > 140 || description.length < 10 || description.length > 5e3 || brand !== null && brand.length > 80) {
        throw new RangeError("Product text fields are outside supported limits.");
      }
      if (!Number.isInteger(input.stockQuantity) || input.stockQuantity < 0 || input.stockQuantity > 1e6) {
        throw new RangeError("Invalid stock quantity.");
      }
      const ageRestriction = Number(input.ageRestriction ?? 0);
      if (!Number.isInteger(ageRestriction) || ageRestriction < 0 || ageRestriction > 21) {
        throw new RangeError("Invalid age restriction.");
      }
      if (input.requiresAgeVerification != null && typeof input.requiresAgeVerification !== "boolean") {
        throw new TypeError("Age verification flag must be boolean.");
      }
      return this.repository.createProduct({
        category,
        name,
        description,
        brand,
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
  listProducts({ query = "", category = null, limit = 30, offset = 0 } = {}) {
    return capture(async () => {
      this.requireUser();
      if (category != null && !CATEGORIES.has(category)) throw new TypeError("Unsupported product category.");
      if (!Number.isInteger(limit) || limit < 1 || limit > 100 || !Number.isInteger(offset) || offset < 0 || offset > 1e4) {
        throw new RangeError("Invalid catalogue pagination.");
      }
      return this.repository.listProducts({ query: String(query).trim().slice(0, 80), category, limit, offset });
    });
  }
  listPendingSellers({ limit = 50 } = {}) {
    return capture(async () => {
      this.requireUser();
      if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw new RangeError("Moderation limit must be between 1 and 100.");
      return this.repository.listPendingSellers(limit);
    });
  }
  listPendingProducts({ limit = 50 } = {}) {
    return capture(async () => {
      this.requireUser();
      if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw new RangeError("Moderation limit must be between 1 and 100.");
      return this.repository.listPendingProducts(limit);
    });
  }
  reviewSeller(input = {}) {
    return capture(async () => {
      this.requireUser();
      const sellerId = requiredId(input.sellerId, "Seller ID");
      if (!["active", "suspended"].includes(input.status)) throw new TypeError("Invalid seller review status.");
      return this.repository.reviewSeller({ sellerId, status: input.status });
    });
  }
  moderateProduct(input = {}) {
    return capture(async () => {
      this.requireUser();
      const productId = requiredId(input.productId, "Product ID");
      const note = String(input.note ?? "");
      if (!["active", "rejected"].includes(input.status) || note.length > 500) {
        throw new TypeError("Invalid product moderation decision.");
      }
      return this.repository.moderateProduct({ productId, status: input.status, note });
    });
  }
  placeOrder(input = {}) {
    return capture(async () => {
      this.requireUser();
      const productId = requiredId(input.productId, "Product ID");
      if (!Number.isInteger(input.quantity) || input.quantity < 1 || input.quantity > 1e4) {
        throw new RangeError("Order quantity must be between 1 and 10000.");
      }
      return this.repository.placeOrder({ productId, quantity: input.quantity, idempotencyKey: idempotencyKey(input.idempotencyKey) });
    });
  }
  shipOrder(input = {}) {
    return capture(async () => {
      this.requireUser();
      const orderId = requiredId(input.orderId, "Order ID");
      const carrier = String(input.carrier ?? "").trim();
      const trackingNumber = String(input.trackingNumber ?? "").trim();
      const rawUrl = String(input.trackingUrl ?? "").trim();
      if (carrier.length < 2 || carrier.length > 80 || trackingNumber.length < 3 || trackingNumber.length > 120) {
        throw new RangeError("Carrier must contain 2\u201380 characters and tracking number 3\u2013120 characters.");
      }
      let trackingUrl = null;
      if (rawUrl) {
        let parsed;
        try {
          parsed = new URL(rawUrl);
        } catch {
          throw new TypeError("Tracking URL must be a valid HTTPS URL.");
        }
        if (parsed.protocol !== "https:" || parsed.username || parsed.password) {
          throw new TypeError("Tracking URL must be HTTPS and cannot contain credentials.");
        }
        trackingUrl = parsed.toString();
      }
      return this.repository.shipOrder({ orderId, carrier, trackingNumber, trackingUrl });
    });
  }
  completeOrder(value) {
    return capture(async () => {
      this.requireUser();
      return this.repository.completeOrder(requiredId(value, "Order ID"));
    });
  }
  cancelOrder(value) {
    return capture(async () => {
      this.requireUser();
      return this.repository.cancelOrder(requiredId(value, "Order ID"));
    });
  }
  openDispute(input = {}) {
    return capture(async () => {
      this.requireUser();
      const orderId = requiredId(input.orderId, "Order ID");
      if (!["not_received", "damaged", "not_as_described", "wrong_item", "seller_unresponsive", "other"].includes(input.reasonCode)) {
        throw new TypeError("Invalid dispute reason.");
      }
      const details = String(input.details ?? "").trim();
      if (details.length < 10 || details.length > 3e3) throw new RangeError("Dispute details must contain 10\u20133000 characters.");
      return this.repository.openDispute({ orderId, reasonCode: input.reasonCode, details });
    });
  }
  respondToDispute(input = {}) {
    return capture(async () => {
      this.requireUser();
      const disputeId = requiredId(input.disputeId, "Dispute ID");
      const response = String(input.response ?? "").trim();
      if (response.length < 5 || response.length > 3e3) throw new RangeError("Seller response must contain 5\u20133000 characters.");
      return this.repository.respondToDispute({ disputeId, response });
    });
  }
  listDisputes({ limit = 50 } = {}) {
    return capture(async () => {
      this.requireUser();
      if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw new RangeError("Dispute limit must be between 1 and 100.");
      return this.repository.listDisputes(limit);
    });
  }
  resolveDispute(input = {}) {
    return capture(async () => {
      this.requireUser();
      const disputeId = requiredId(input.disputeId, "Dispute ID");
      const note = String(input.note ?? "").trim();
      if (!["refund_buyer", "release_to_seller"].includes(input.decision)) throw new TypeError("Invalid dispute decision.");
      if (note.length < 5 || note.length > 1e3) throw new RangeError("Resolution note must contain 5\u20131000 characters.");
      return this.repository.resolveDispute({ disputeId, decision: input.decision, note });
    });
  }
  createReview(input = {}) {
    return capture(async () => {
      this.requireUser();
      const orderId = requiredId(input.orderId, "Order ID");
      const body = String(input.body ?? "");
      if (!Number.isInteger(input.rating) || input.rating < 1 || input.rating > 5 || body.length > 2e3) {
        throw new RangeError("Invalid review.");
      }
      return this.repository.createReview({ orderId, rating: input.rating, body });
    });
  }
  listProductReviews({ productId, limit = 20, offset = 0 }) {
    return capture(async () => {
      this.requireUser();
      const id = requiredId(productId, "Product ID");
      if (!Number.isInteger(limit) || limit < 1 || limit > 50 || !Number.isInteger(offset) || offset < 0 || offset > 5e3) {
        throw new RangeError("Invalid review pagination.");
      }
      return this.repository.listProductReviews({ productId: id, limit, offset });
    });
  }
  listSellerProducts({ limit = 50 } = {}) {
    return capture(async () => {
      this.requireUser();
      if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw new RangeError("Seller product limit must be between 1 and 100.");
      return this.repository.listSellerProducts(limit);
    });
  }
  updateStock(input = {}) {
    return capture(async () => {
      this.requireUser();
      const productId = requiredId(input.productId, "Product ID");
      if (!Number.isInteger(input.stockQuantity) || input.stockQuantity < 0 || input.stockQuantity > 1e6) {
        throw new RangeError("Stock quantity must be an integer between 0 and 1000000.");
      }
      return this.repository.updateStock({ productId, stockQuantity: input.stockQuantity });
    });
  }
  getSellerDashboard() {
    return capture(async () => {
      this.requireUser();
      return this.repository.getSellerDashboard();
    });
  }
  getMyOrders({ limit = 50 } = {}) {
    return capture(async () => {
      this.requireUser();
      if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw new RangeError("Order limit must be between 1 and 100.");
      return this.repository.getMyOrders(limit);
    });
  }
}
export {
  MarketplaceService
};
