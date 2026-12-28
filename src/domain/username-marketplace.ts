import { normalizeUsername, validateUsername } from './username.js';
import { normalizeCurrencyCode, toMinorUnits } from './money.js';

export type UsernameAssetType = 'account_handle' | 'channel_handle' | 'platform_reserve';

export interface UsernameListingInput {
  readonly username?: unknown;
  readonly sellerUserId?: unknown;
  readonly assetType?: unknown;
  readonly assetId?: unknown;
  readonly platformAdmin?: unknown;
  readonly occupied?: unknown;
  readonly ownershipVerified?: unknown;
  readonly assetOwnerUserId?: unknown;
  readonly priceMinorUnits?: unknown;
  readonly currencyCode?: unknown;
  readonly createdAt?: unknown;
}

export interface UsernameListing {
  readonly username: string;
  readonly sellerUserId: string;
  readonly assetType: UsernameAssetType;
  readonly assetId: string | null;
  readonly priceMinorUnits: bigint;
  readonly currencyCode: string;
  readonly status: 'active';
  readonly createdAt: string;
}

export interface UsernameIssueContext {
  readonly platformAdmin?: boolean;
  readonly occupied?: boolean;
  readonly reservedByPolicy?: boolean;
}

export interface UsernamePurchaseContext {
  readonly buyerUserId?: unknown;
  readonly currentOwnerUserId?: unknown;
  readonly occupied?: boolean;
}

const ID = /^[A-Za-z0-9._:-]{1,128}$/;
const requiredId = (value: unknown, label: string): string => {
  const result = String(value ?? '').trim();
  if (!ID.test(result)) throw new TypeError(label + ' is invalid.');
  return result;
};
const positivePrice = (value: unknown): bigint => {
  const amount = toMinorUnits(value as bigint | number | string);
  if (amount <= 0n) throw new RangeError('Listing price must be positive.');
  return amount;
};

/** A listing transfers a handle assignment only, never account credentials or ownership. */
export function createUsernameListing(input: UsernameListingInput = {}): UsernameListing {
  const checked = validateUsername(input.username);
  if (!checked.ok) throw new TypeError(checked.error);
  const sellerUserId = requiredId(input.sellerUserId, 'Seller ID');
  const assetType = input.assetType as UsernameAssetType;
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
    createdAt: new Date((input.createdAt ?? Date.now()) as string | number | Date).toISOString()
  });
}

export function assertUsernameCanBeIssued(
  username: unknown,
  { platformAdmin, occupied, reservedByPolicy = false }: UsernameIssueContext = {}
): string {
  const checked = validateUsername(username);
  if (!checked.ok) throw new TypeError(checked.error);
  if (platformAdmin !== true) throw new Error('Platform administrator permission is required.');
  if (occupied !== false) throw new Error('Username availability must be verified as unoccupied before issuance.');
  if (reservedByPolicy === true) throw new Error('This username is reserved by platform policy.');
  return checked.username;
}

export function assertUsernamePurchaseAllowed(
  listing: UsernameListing | null | undefined,
  { buyerUserId, currentOwnerUserId, occupied }: UsernamePurchaseContext = {}
): { readonly username: string; readonly buyerUserId: string } {
  if (!listing || listing.status !== 'active') throw new Error('Username listing is not active.');
  const buyer = requiredId(buyerUserId, 'Buyer ID');
  if (buyer === listing.sellerUserId) throw new Error('A seller cannot purchase their own listing.');
  if (occupied !== false && !(occupied === true && currentOwnerUserId === listing.sellerUserId)) {
    throw new Error('Username occupancy is unknown or ownership changed; the listing must be suspended.');
  }
  return Object.freeze({ username: normalizeUsername(listing.username), buyerUserId: buyer });
}
