import {
  validateProductDraft,
  assertReviewEligible,
  assertRinProductEligible,
  RIN_MARKET_PERMISSIONS,
  type ProductDraft,
  type ProductCategory
} from '../../src/domain/marketplace-product.ts';
import {
  createUsernameListing,
  assertUsernameCanBeIssued,
  assertUsernamePurchaseAllowed,
  type UsernameListing,
  type UsernameAssetType
} from '../../src/domain/username-marketplace.ts';

const category: ProductCategory = 'electronics';
const product: ProductDraft = validateProductDraft({
  sellerId: 'seller-1',
  name: 'Wireless Keyboard',
  description: 'Compact keyboard with a USB receiver.',
  category,
  priceMinorUnits: '59900',
  currencyCode: 'LUNA',
  images: ['https://cdn.example.com/keyboard.webp'],
  attributes: { layout: 'US', wireless: true }
});
const listing: UsernameListing = createUsernameListing({
  username: '@RIM_Channel',
  sellerUserId: 'seller-1',
  assetType: 'channel_handle' satisfies UsernameAssetType,
  assetId: 'channel-1',
  assetOwnerUserId: 'seller-1',
  ownershipVerified: true,
  priceMinorUnits: '50000',
  currencyCode: 'LUNA'
});
const reviewAllowed: true = assertReviewEligible({
  orderStatus: 'completed', orderBuyerId: 'buyer-1', reviewerUserId: 'buyer-1',
  orderProductId: 'product-1', productId: 'product-1'
});
const rinAllowed: true = assertRinProductEligible(
  { status: 'active', ageRestriction: 0 },
  { userAge: 16, ageVerified: false }
);
const issuedUsername: string = assertUsernameCanBeIssued('@RIM_New', {
  platformAdmin: true, occupied: false
});
const transfer = assertUsernamePurchaseAllowed(listing, {
  buyerUserId: 'buyer-2', occupied: false
});
const submitOrder: false = RIN_MARKET_PERMISSIONS.submitOrder;
const restrictedAccess: false = RIN_MARKET_PERMISSIONS.ageRestrictedItemsAccessibleToMinors;

// @ts-expect-error a product price is represented in integer minor units, never as a float.
validateProductDraft({ category, priceMinorUnits: 1.25 });
// @ts-expect-error the marketplace domain does not grant RIN direct checkout.
const directCheckout: true = RIN_MARKET_PERMISSIONS.submitOrder;
void product; void reviewAllowed; void rinAllowed; void issuedUsername; void transfer;
void submitOrder; void restrictedAccess; void directCheckout;
