const RPC = Object.freeze({
  issue: "rim_security_issue_instrument",
  markets: "rim_security_list_markets",
  snapshot: "rim_security_market_snapshot",
  positions: "rim_security_my_positions",
  orders: "rim_security_my_orders",
  place: "rim_security_place_limit_order",
  cancel: "rim_security_cancel_order",
  cashflows: "rim_security_my_bond_cashflows",
  obligations: "rim_security_admin_list_bond_obligations",
  processObligations: "rim_security_admin_process_bond_obligations"
});
class ChannelSecuritiesRepository {
  client;
  constructor(client) {
    if (!client || typeof client.rpc !== "function") throw new TypeError("Supabase RPC client is required.");
    this.client = client;
  }
  async #rpc(name, args = {}) {
    const { data, error } = await this.client.rpc(name, args);
    if (error) throw error;
    return data;
  }
  issueInstrument(input) {
    return this.#rpc(RPC.issue, {
      p_channel_id: input.channelId,
      p_instrument_type: input.instrumentType,
      p_symbol: input.symbol,
      p_name: input.name,
      p_description: input.description,
      p_currency_code: input.currencyCode,
      p_total_units: input.totalUnits,
      p_initial_price_minor_units: input.initialPriceMinorUnits,
      p_par_value_minor_units: input.parValueMinorUnits,
      p_coupon_rate_bps: input.couponRateBps,
      p_coupon_period_days: input.couponPeriodDays,
      p_maturity_at: input.maturityAt,
      p_idempotency_key: input.idempotencyKey
    });
  }
  async getMarkets() {
    const data = await this.#rpc(RPC.markets);
    return Array.isArray(data) ? data : [];
  }
  async getMyChannels() {
    const data = await this.#rpc("rim_security_my_channels");
    return Array.isArray(data) ? data : [];
  }
  getMarketSnapshot(marketId, depth = 20) {
    return this.#rpc(RPC.snapshot, { p_market_id: marketId, p_depth: depth });
  }
  async getMyPositions(limit = 50) {
    const data = await this.#rpc(RPC.positions, { p_limit: limit });
    return Array.isArray(data) ? data : [];
  }
  async getMyOrders(limit = 50) {
    const data = await this.#rpc(RPC.orders, { p_limit: limit });
    return Array.isArray(data) ? data : [];
  }
  placeLimitOrder(input) {
    return this.#rpc(RPC.place, {
      p_market_id: input.marketId,
      p_side: input.side,
      p_limit_price_minor_units: input.limitPriceMinorUnits,
      p_quantity_units: input.quantityUnits,
      p_idempotency_key: input.idempotencyKey,
      p_expires_at: input.expiresAt
    });
  }
  cancelOrder(orderId) {
    return this.#rpc(RPC.cancel, { p_order_id: orderId });
  }
  async getMyBondCashflows(limit = 50) {
    const data = await this.#rpc(RPC.cashflows, { p_limit: limit });
    return Array.isArray(data) ? data : [];
  }
  async listAdminBondObligations(limit = 100) {
    const data = await this.#rpc(RPC.obligations, { p_limit: limit });
    return Array.isArray(data) ? data : [];
  }
  processBondObligations(limit = 50) {
    return this.#rpc(RPC.processObligations, { p_limit: limit });
  }
  subscribeToQuotes(marketId, onTick) {
    if (typeof this.client.channel !== "function" || typeof this.client.removeChannel !== "function") {
      throw new TypeError("Supabase Realtime is unavailable on this client.");
    }
    if (typeof onTick !== "function") throw new TypeError("Quote callback is required.");
    const id = String(marketId ?? "").trim();
    if (!id) throw new TypeError("Market ID is required.");
    const channel = this.client.channel("rim-security-quotes:" + id).on("postgres_changes", {
      event: "INSERT",
      schema: "public",
      table: "rim_security_quote_ticks",
      filter: "market_id=eq." + id
    }, (payload) => onTick(payload?.new ?? null)).subscribe();
    return () => this.client.removeChannel(channel);
  }
}
export {
  ChannelSecuritiesRepository
};
