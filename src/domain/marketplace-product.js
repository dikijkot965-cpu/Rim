import { normalizeCurrencyCode } from './money.js';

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
  let priceMinorUnits;
  try {
    if(typeof input.priceMinorUnits==='number'&&!Number.isSafeInteger(input.priceMinorUnits))throw new TypeError();
    priceMinorUnits=BigInt(input.priceMinorUnits);
  } catch { throw new TypeError('Product price must be integer minor units.'); }
  if (priceMinorUnits <= 0n) throw new RangeError('Product price must be positive.');
  const ageRestriction=Number(input.ageRestriction??0);
  if(!Number.isInteger(ageRestriction)||ageRestriction<0||ageRestriction>21)throw new RangeError('Invalid product age restriction.');
  const requiresAgeVerification=input.requiresAgeVerification===true;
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
    ageRestriction, requiresAgeVerification,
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

/** Enforce age gates before RIN may surface a product or add it to a cart. */
export function assertRinProductEligible(product,{userAge=null,ageVerified=false}={}) {
  if(!product||typeof product!=='object')throw new TypeError('A verified product is required.');
  const minimumAge=Number(product.ageRestriction??0);
  if(!Number.isInteger(minimumAge)||minimumAge<0||minimumAge>21)throw new Error('Product age metadata is invalid.');
  if(product.status!=='active')throw new Error('Only moderated active products are available to RIN.');
  const requiresAgeVerification=product.requiresAgeVerification===true||minimumAge>0;
  if(requiresAgeVerification) {
    const age=Number(userAge);
    if(userAge==null||!Number.isInteger(age)||age<0||age>120||age<minimumAge||ageVerified!==true) {
      throw new Error('This product requires verified age eligibility and is unavailable to minors.');
    }
  }
  return true;
}

/** RIN can discover and compare safe catalogue items; it cannot silently check out. */
export const RIN_MARKET_PERMISSIONS = Object.freeze({
  searchProducts: true, recommendProducts: true, summarizeReviews: true,
  addToCart: true, submitOrder: false, bypassModeration: false,
  purchaseRequiresExplicitUserConfirmation: true, restrictedCategoriesAvailable: false,
  ageRestrictedItemsAccessibleToMinors: false
});
