const RPC = Object.freeze({
  issue: 'rim_security_issue_instrument',
  markets: 'rim_security_list_markets',
  snapshot: 'rim_security_market_snapshot',
  positions: 'rim_security_my_positions',
  orders: 'rim_security_my_orders',
  place: 'rim_security_place_limit_order',
  cancel: 'rim_security_cancel_order',
  cashflows: 'rim_security_my_bond_cashflows',
  obligations: 'rim_security_admin_list_bond_obligations',
  processObligations: 'rim_security_admin_process_bond_obligations'
} as const);

import type {
  SecurityIssueInstrumentCommand,
  SecurityLimitOrderCommand
} from '../../application/channel-securities-service.js';

export interface ChannelSecuritiesRpcResponse { readonly data: unknown; readonly error: unknown; }
export interface ChannelSecuritiesRealtimePayload { readonly new?: unknown; }
export interface ChannelSecuritiesRealtimeFilter {
  readonly event: 'INSERT';
  readonly schema: 'public';
  readonly table: 'rim_security_quote_ticks';
  readonly filter: string;
}
export interface ChannelSecuritiesRealtimeChannel {
  on(
    event: 'postgres_changes',
    filter: ChannelSecuritiesRealtimeFilter,
    callback: (payload: ChannelSecuritiesRealtimePayload) => void
  ): ChannelSecuritiesRealtimeChannel;
  subscribe(): ChannelSecuritiesRealtimeChannel;
}
export interface ChannelSecuritiesRpcClient {
  rpc(name: string, args?: Record<string, unknown>): PromiseLike<ChannelSecuritiesRpcResponse>;
  channel?: (name: string) => ChannelSecuritiesRealtimeChannel;
  removeChannel?: (channel: ChannelSecuritiesRealtimeChannel) => unknown;
}

/** RPC-only adapter; all financial writes remain server-authoritative. */
export class ChannelSecuritiesRepository {
  private readonly client: ChannelSecuritiesRpcClient;

  constructor(client: ChannelSecuritiesRpcClient) {
    if (!client || typeof client.rpc !== 'function') throw new TypeError('Supabase RPC client is required.');
    this.client = client;
  }

  async #rpc(name: string, args: Record<string, unknown> = {}): Promise<unknown> {
    const { data, error } = await this.client.rpc(name, args);
    if (error) throw error;
    return data;
  }

  issueInstrument(input: SecurityIssueInstrumentCommand): Promise<unknown> {
    return this.#rpc(RPC.issue, {
      p_channel_id: input.channelId, p_instrument_type: input.instrumentType, p_symbol: input.symbol,
      p_name: input.name, p_description: input.description, p_currency_code: input.currencyCode,
      p_total_units: input.totalUnits, p_initial_price_minor_units: input.initialPriceMinorUnits,
      p_par_value_minor_units: input.parValueMinorUnits, p_coupon_rate_bps: input.couponRateBps,
      p_coupon_period_days: input.couponPeriodDays, p_maturity_at: input.maturityAt,
      p_idempotency_key: input.idempotencyKey
    });
  }

  async getMarkets(): Promise<readonly unknown[]> {
    const data = await this.#rpc(RPC.markets);
    return Array.isArray(data) ? data : [];
  }

  async getMyChannels(): Promise<readonly unknown[]> {
    const data = await this.#rpc('rim_security_my_channels');
    return Array.isArray(data) ? data : [];
  }

  getMarketSnapshot(marketId: string, depth = 20): Promise<unknown> {
    return this.#rpc(RPC.snapshot, { p_market_id: marketId, p_depth: depth });
  }

  async getMyPositions(limit = 50): Promise<readonly unknown[]> {
    const data = await this.#rpc(RPC.positions, { p_limit: limit });
    return Array.isArray(data) ? data : [];
  }

  async getMyOrders(limit = 50): Promise<readonly unknown[]> {
    const data = await this.#rpc(RPC.orders, { p_limit: limit });
    return Array.isArray(data) ? data : [];
  }

  placeLimitOrder(input: SecurityLimitOrderCommand): Promise<unknown> {
    return this.#rpc(RPC.place, {
      p_market_id: input.marketId, p_side: input.side, p_limit_price_minor_units: input.limitPriceMinorUnits,
      p_quantity_units: input.quantityUnits, p_idempotency_key: input.idempotencyKey, p_expires_at: input.expiresAt
    });
  }

  cancelOrder(orderId: string): Promise<unknown> { return this.#rpc(RPC.cancel, { p_order_id: orderId }); }

  async getMyBondCashflows(limit = 50): Promise<readonly unknown[]> {
    const data = await this.#rpc(RPC.cashflows, { p_limit: limit });
    return Array.isArray(data) ? data : [];
  }

  async listAdminBondObligations(limit = 100): Promise<readonly unknown[]> {
    const data = await this.#rpc(RPC.obligations, { p_limit: limit });
    return Array.isArray(data) ? data : [];
  }

  processBondObligations(limit = 50): Promise<unknown> {
    return this.#rpc(RPC.processObligations, { p_limit: limit });
  }

  subscribeToQuotes(marketId: string, onTick: (tick: unknown | null) => void): () => unknown {
    if (typeof this.client.channel !== 'function' || typeof this.client.removeChannel !== 'function') {
      throw new TypeError('Supabase Realtime is unavailable on this client.');
    }
    if (typeof onTick !== 'function') throw new TypeError('Quote callback is required.');
    const id = String(marketId ?? '').trim();
    if (!id) throw new TypeError('Market ID is required.');
    const channel = this.client.channel('rim-security-quotes:' + id)
      .on('postgres_changes', {
        event: 'INSERT', schema: 'public', table: 'rim_security_quote_ticks',
        filter: 'market_id=eq.' + id
      }, payload => onTick(payload?.new ?? null))
      .subscribe();
    return () => this.client.removeChannel!(channel);
  }
}
