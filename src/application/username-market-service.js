import { normalizeCurrencyCode } from "../domain/money.js";
const HANDLE = /^[a-z0-9_]{3,24}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const IDEMPOTENCY = /^[A-Za-z0-9._:-]{8,160}$/;
const MAX_SIGNED_INT64 = 9223372036854775807n;
async function capture(operation) {
  try {
    return { ok: true, value: await operation() };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error : new Error(String(error)) };
  }
}
function normalizeHandle(value, label) {
  const result = String(value ?? "").trim().replace(/^@/, "").toLowerCase();
  if (!HANDLE.test(result)) throw new TypeError(label + " must be 3\u201324 lowercase letters, digits or underscores.");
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
function listingId(value) {
  const result = String(value ?? "").trim();
  if (!UUID.test(result)) throw new TypeError("Listing ID must be a UUID.");
  return result;
}
function idempotencyKey(value) {
  const result = String(value ?? "").trim();
  if (!IDEMPOTENCY.test(result)) throw new TypeError("Idempotency key must contain 8\u2013160 safe characters.");
  return result;
}
class UsernameMarketService {
  repository;
  getUser;
  constructor({ repository, getUser }) {
    if (!repository) throw new TypeError("Username market repository is required.");
    this.repository = repository;
    this.getUser = getUser ?? (() => null);
  }
  requireUser() {
    const user = this.getUser();
    if (!user?.id) throw new Error("Authentication is required.");
    return String(user.id);
  }
  listListings({ query = "", currencyCode = null, limit = 50 } = {}) {
    return capture(async () => {
      this.requireUser();
      if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw new RangeError("Listing limit must be between 1 and 100.");
      const normalizedQuery = String(query ?? "").trim().replace(/^@/, "").toLowerCase();
      if (normalizedQuery.length > 24) throw new RangeError("Username search is too long.");
      return this.repository.listListings({
        query: normalizedQuery || null,
        currencyCode: currencyCode ? normalizeCurrencyCode(currencyCode) : null,
        limit
      });
    });
  }
  listMyListings({ limit = 50 } = {}) {
    return capture(async () => {
      this.requireUser();
      if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw new RangeError("Listing limit must be between 1 and 100.");
      return this.repository.listMyListings(limit);
    });
  }
  canAdmin() {
    return capture(async () => {
      this.requireUser();
      return Boolean(await this.repository.canAdmin());
    });
  }
  createListing(input = {}) {
    return capture(async () => {
      this.requireUser();
      const current = normalizeHandle(input.handle, "Current username");
      const replacement = normalizeHandle(input.replacementHandle, "Replacement username");
      if (current === replacement) throw new TypeError("Replacement username must be different.");
      return this.repository.createListing({
        handle: current,
        replacementHandle: replacement,
        priceMinorUnits: positiveMinor(input.priceMinorUnits),
        currencyCode: normalizeCurrencyCode(input.currencyCode)
      });
    });
  }
  adminListUnclaimed(input = {}) {
    return capture(async () => {
      this.requireUser();
      return this.repository.adminListUnclaimed({
        handle: normalizeHandle(input.handle, "Username"),
        priceMinorUnits: positiveMinor(input.priceMinorUnits),
        currencyCode: normalizeCurrencyCode(input.currencyCode)
      });
    });
  }
  buy(input = {}) {
    return capture(async () => {
      this.requireUser();
      return this.repository.buy({
        listingId: listingId(input.listingId),
        idempotencyKey: idempotencyKey(input.idempotencyKey)
      });
    });
  }
  cancelListing(value) {
    return capture(async () => {
      this.requireUser();
      return this.repository.cancelListing(listingId(value));
    });
  }
}
export {
  UsernameMarketService
};
