const RPC = Object.freeze({
  list: "rim_username_market_listings",
  mine: "rim_username_market_my_listings",
  canAdmin: "rim_username_market_can_admin",
  create: "rim_username_market_create_listing",
  adminList: "rim_username_market_admin_list_unclaimed",
  buy: "rim_username_market_buy",
  cancel: "rim_username_market_cancel_listing"
});
class UsernameMarketRepository {
  client;
  constructor(client) {
    if (!client || typeof client.rpc !== "function") throw new TypeError("Supabase RPC client is required.");
    this.client = client;
  }
  async call(name, args = {}) {
    const { data, error } = await this.client.rpc(name, args);
    if (error) throw error;
    return data;
  }
  async listListings({ query = null, currencyCode = null, limit = 50 } = {}) {
    const data = await this.call(RPC.list, { p_query: query, p_currency_code: currencyCode, p_limit: limit });
    return Array.isArray(data) ? data : [];
  }
  async listMyListings(limit = 50) {
    const data = await this.call(RPC.mine, { p_limit: limit });
    return Array.isArray(data) ? data : [];
  }
  async canAdmin() {
    return Boolean(await this.call(RPC.canAdmin));
  }
  createListing(input) {
    return this.call(RPC.create, {
      p_handle: input.handle,
      p_replacement_handle: input.replacementHandle,
      p_price_minor_units: input.priceMinorUnits,
      p_currency_code: input.currencyCode
    });
  }
  adminListUnclaimed(input) {
    return this.call(RPC.adminList, {
      p_handle: input.handle,
      p_price_minor_units: input.priceMinorUnits,
      p_currency_code: input.currencyCode
    });
  }
  buy(input) {
    return this.call(RPC.buy, { p_listing_id: input.listingId, p_idempotency_key: input.idempotencyKey });
  }
  cancelListing(value) {
    return this.call(RPC.cancel, { p_listing_id: value });
  }
}
export {
  UsernameMarketRepository
};
