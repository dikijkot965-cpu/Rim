import {
  UsernameMarketService,
  type UsernameMarketResult,
  type CreateUsernameMarketListingInput
} from '../../src/application/username-market-service.ts';
import {
  UsernameMarketRepository,
  type UsernameMarketRpcClient
} from '../../src/infrastructure/supabase/username-market-repository.ts';

const client: UsernameMarketRpcClient = {
  rpc: async (_name, _args) => ({ data: [], error: null })
};
const repository = new UsernameMarketRepository(client);
const service = new UsernameMarketService({ repository, getUser: () => ({ id: 'user-1' }) });
const listing: CreateUsernameMarketListingInput = {
  handle: 'rim_old',
  replacementHandle: 'rim_new',
  priceMinorUnits: '10000',
  currencyCode: 'LUNA'
};
const result: Promise<UsernameMarketResult<unknown>> = service.createListing(listing);
void service.buy({ listingId: '00000000-0000-4000-8000-000000000001', idempotencyKey: 'username-market-001' });
// @ts-expect-error a listing command must include the currency used for its integer price.
void service.createListing({ ...listing, currencyCode: 42 });
void result;
