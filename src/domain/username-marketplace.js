import { normalizeUsername, validateUsername } from './username.js';
import { normalizeCurrencyCode, toMinorUnits } from './money.js';

const ID = /^[A-Za-z0-9._:-]{1,128}$/;
const requiredId = (value, label) => {
  const result = String(value ?? '').trim();
  if (!ID.test(result)) throw new TypeError(label + ' is invalid.');
  return result;
};
const positivePrice = value => {
  const amount = toMinorUnits(value);
  if (amount <= 0n) throw new RangeError('Listing price must be positive.');
  return amount;
};

/** A listing transfers a handle assignment only, never account credentials or ownership. */
export function createUsernameListing(input = {}) {
  const checked = validateUsername(input.username);
  if (!checked.ok) throw new TypeError(checked.error);
  const sellerUserId = requiredId(input.sellerUserId, 'Seller ID');
  const assetType = input.assetType;
  if (!['account_handle', 'channel_handle', 'platform_reserve'].includes(assetType)) {
    throw new TypeError('Unsupported username asset type.');
  }
  const platformReserve = assetType === 'platform_reserve';
  if (platformReserve) {
    if (input.platformAdmin !== true) throw new Error('Only a platform administrator may list a reserved handle.');
    if (input.occupied !== false) throw new Error('An occupied username cannot be issued or listed.');
  } else {
    requiredId(input.assetId, 'Linked account or channel ID');
    if (input.ownershipVerified !== true) throw new Error('Seller ownership must be verified before listing.');
    if (input.assetOwnerUserId !== sellerUserId) throw new Error('Seller does not control the linked account or channel.');
  }
  return Object.freeze({
    username: checked.username, sellerUserId, assetType,
    assetId: platformReserve ? null : String(input.assetId).trim(),
    priceMinorUnits: positivePrice(input.priceMinorUnits),
    currencyCode: normalizeCurrencyCode(input.currencyCode),
    status: 'active',
    createdAt: new Date(input.createdAt ?? Date.now()).toISOString()
  });
}

export function assertUsernameCanBeIssued(username, { platformAdmin, occupied, reservedByPolicy = false } = {}) {
  const checked = validateUsername(username);
  if (!checked.ok) throw new TypeError(checked.error);
  if (platformAdmin !== true) throw new Error('Platform administrator permission is required.');
  if (occupied !== false) throw new Error('Username availability must be verified as unoccupied before issuance.');
  if (reservedByPolicy === true) throw new Error('This username is reserved by platform policy.');
  return checked.username;
}

export function assertUsernamePurchaseAllowed(listing, { buyerUserId, currentOwnerUserId, occupied } = {}) {
  if (!listing || listing.status !== 'active') throw new Error('Username listing is not active.');
  const buyer = requiredId(buyerUserId, 'Buyer ID');
  if (buyer === listing.sellerUserId) throw new Error('A seller cannot purchase their own listing.');
  if (occupied !== false && !(occupied === true && currentOwnerUserId === listing.sellerUserId)) {
    throw new Error('Username occupancy is unknown or ownership changed; the listing must be suspended.');
  }
  return Object.freeze({ username: normalizeUsername(listing.username), buyerUserId: buyer });
}
