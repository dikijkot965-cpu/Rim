import {
  MarketplaceService,
  type MarketplaceServiceResult,
  type CreateMarketplaceProductInput
} from '../../src/application/marketplace-service.ts';
import { MarketplaceRepository, type MarketplaceRpcClient } from '../../src/infrastructure/supabase/marketplace-repository.ts';

const client: MarketplaceRpcClient = {
  rpc: async (_name, _args) => ({ data: { ok: true }, error: null })
};
const repository = new MarketplaceRepository(client);
const service = new MarketplaceService({ repository, getUser: () => ({ id: 'user-1' }) });
const product: CreateMarketplaceProductInput = {
  category: 'books',
  name: 'RIM handbook',
  description: 'A detailed product description for the marketplace.',
  currencyCode: 'LUNA',
  priceMinorUnits: '1250',
  stockQuantity: 4,
  images: ['https://cdn.example.test/book.png'],
  attributes: { pages: 240 },
  ageRestriction: 0,
  requiresAgeVerification: false
};
const result: Promise<MarketplaceServiceResult<unknown>> = service.createProduct(product);
void service.placeOrder({ productId: 'product-1', quantity: 2, idempotencyKey: 'market-order-0001' });
// @ts-expect-error marketplace product categories are a closed domain.
void service.createProduct({ ...product, category: 'weapons' });
// @ts-expect-error order quantity must be a number.
void service.placeOrder({ productId: 'product-1', quantity: '2', idempotencyKey: 'market-order-0001' });
void result;
