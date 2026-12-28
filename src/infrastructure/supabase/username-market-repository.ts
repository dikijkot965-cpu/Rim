const RPC = Object.freeze({
  list: 'rim_username_market_listings',
  mine: 'rim_username_market_my_listings',
  canAdmin: 'rim_username_market_can_admin',
  create: 'rim_username_market_create_listing',
  adminList: 'rim_username_market_admin_list_unclaimed',
  buy: 'rim_username_market_buy',
  cancel: 'rim_username_market_cancel_listing'
});

export interface UsernameMarketRpcResponse {
  readonly data: unknown;
  readonly error: unknown;
}
export interface UsernameMarketRpcClient {
  rpc(name: string, args?: Record<string, unknown>): PromiseLike<UsernameMarketRpcResponse>;
}
export interface UsernameMarketListRpcInput {
  readonly query?: string | null;
  readonly currencyCode?: string | null;
  readonly limit?: number;
}
export interface UsernameMarketCreateRpcInput {
  readonly handle: string;
  readonly replacementHandle: string;
  readonly priceMinorUnits: string;
  readonly currencyCode: string;
}
export interface UsernameMarketAdminListRpcInput {
  readonly handle: string;
  readonly priceMinorUnits: string;
  readonly currencyCode: string;
}
export interface UsernameMarketBuyRpcInput {
  readonly listingId: string;
  readonly idempotencyKey: string;
}

/** RPC-only adapter. Handle ownership and settlement remain server-authoritative. */
export class UsernameMarketRepository {
  private readonly client: UsernameMarketRpcClient;

  constructor(client: UsernameMarketRpcClient) {
    if (!client || typeof client.rpc !== 'function') throw new TypeError('Supabase RPC client is required.');
    this.client = client;
  }

  async call(name: string, args: Record<string, unknown> = {}): Promise<unknown> {
    const { data, error } = await this.client.rpc(name, args);
    if (error) throw error;
    return data;
  }

  async listListings({ query = null, currencyCode = null, limit = 50 }: UsernameMarketListRpcInput = {}): Promise<readonly unknown[]> {
    const data = await this.call(RPC.list, { p_query: query, p_currency_code: currencyCode, p_limit: limit });
    return Array.isArray(data) ? data : [];
  }

  async listMyListings(limit = 50): Promise<readonly unknown[]> {
    const data = await this.call(RPC.mine, { p_limit: limit });
    return Array.isArray(data) ? data : [];
  }

  async canAdmin(): Promise<boolean> {
    return Boolean(await this.call(RPC.canAdmin));
  }

  createListing(input: UsernameMarketCreateRpcInput): Promise<unknown> {
    return this.call(RPC.create, {
      p_handle: input.handle,
      p_replacement_handle: input.replacementHandle,
      p_price_minor_units: input.priceMinorUnits,
      p_currency_code: input.currencyCode
    });
  }

  adminListUnclaimed(input: UsernameMarketAdminListRpcInput): Promise<unknown> {
    return this.call(RPC.adminList, {
      p_handle: input.handle,
      p_price_minor_units: input.priceMinorUnits,
      p_currency_code: input.currencyCode
    });
  }

  buy(input: UsernameMarketBuyRpcInput): Promise<unknown> {
    return this.call(RPC.buy, { p_listing_id: input.listingId, p_idempotency_key: input.idempotencyKey });
  }

  cancelListing(value: string): Promise<unknown> {
    return this.call(RPC.cancel, { p_listing_id: value });
  }
}
