import { normalizeCurrencyCode, toMinorUnits } from './money.js';

const ID = /^[A-Za-z0-9._:-]{1,128}$/;
const ALLOWED_CATEGORIES = new Set([
  'electronics', 'home', 'clothing', 'books', 'stationery', 'toys',
  'pets', 'beauty', 'groceries', 'garden', 'craft', 'digital_goods'
]);
const text = (value, label, min, max) => {
  const result = String(value ?? '').trim();
  if (result.length < min || result.length > max) throw new RangeError(label + ' must contain ' + min + '–' + max + ' characters.');
  return result;
};
const id = (value, label) => {
  const result = String(value ?? '').trim();
  if (!ID.test(result)) throw new TypeError(label + ' is invalid.');
  return result;
};
const safeImage = value => {
  const url = new URL(String(value));
  if (url.protocol !== 'https:' || url.username || url.password) throw new TypeError('Product images must use secure HTTPS URLs.');
  return url.toString();
};

/** Validate a seller draft before moderation; publishing remains server-authorized. */
export function validateProductDraft(input = {}) {
  const category = String(input.category ?? '');
  if (!ALLOWED_CATEGORIES.has(category)) throw new TypeError('Unsupported or restricted product category.');
  const priceMinorUnits = toMinorUnits(input.priceMinorUnits);
  if (priceMinorUnits <= 0n) throw new RangeError('Product price must be positive.');
  const images = Array.isArray(input.images) ? input.images.map(safeImage) : [];
  if (images.length < 1 || images.length > 12) throw new RangeError('A product must contain 1–12 images.');
  const attributes = input.attributes ?? {};
  if (!attributes || typeof attributes !== 'object' || Array.isArray(attributes)) throw new TypeError('Product attributes must be an object.');
  const entries = Object.entries(attributes);
  if (entries.length > 40) throw new RangeError('A product may contain at most 40 characteristics.');
  const normalizedAttributes = Object.create(null);
  for (const [key, value] of entries) {
    const name = text(key, 'Characteristic name', 1, 60);
    if (!['string', 'number', 'boolean'].includes(typeof value) || (typeof value === 'number' && !Number.isFinite(value))) throw new TypeError('Characteristics must be finite scalar values.');
    normalizedAttributes[name] = text(String(value), 'Characteristic value', 1, 240);
  }
  const company = input.company == null ? null : Object.freeze({
    legalName: text(input.company.legalName, 'Seller legal name', 2, 160),
    registrationId: text(input.company.registrationId, 'Seller registration ID', 3, 40),
    taxId: input.company.taxId == null ? null : text(input.company.taxId, 'Seller tax ID', 3, 24)
  });
  return Object.freeze({
    sellerId: id(input.sellerId, 'Seller ID'),
    name: text(input.name, 'Product name', 3, 140),
    description: text(input.description, 'Product description', 10, 5000),
    category, brand: input.brand == null ? null : text(input.brand, 'Brand', 1, 80),
    priceMinorUnits, currencyCode: normalizeCurrencyCode(input.currencyCode),
    images: Object.freeze(images), attributes: Object.freeze(normalizedAttributes),
    company, status: 'draft'
  });
}

/** Reviews are accepted only after the server verifies a completed order. */
export function assertReviewEligible({ orderStatus, orderBuyerId, reviewerUserId, orderProductId, productId } = {}) {
  if (orderStatus !== 'completed') throw new Error('Only completed orders may be reviewed.');
  if (!orderBuyerId || orderBuyerId !== reviewerUserId) throw new Error('Only the verified buyer may review this order.');
  if (!orderProductId || orderProductId !== productId) throw new Error('The order does not contain this product.');
  return true;
}

/** RIN can discover and compare safe catalogue items; it cannot silently check out. */
export const RIN_MARKET_PERMISSIONS = Object.freeze({
  searchProducts: true, recommendProducts: true, summarizeReviews: true,
  addToCart: true, submitOrder: false, bypassModeration: false,
  purchaseRequiresExplicitUserConfirmation: true, restrictedCategoriesAvailable: false
});
