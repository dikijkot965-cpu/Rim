const RPC = Object.freeze({
  registerSeller: 'rim_market_register_seller',
  createProduct: 'rim_market_create_product',
  listProducts: 'rim_market_list_products',
  pendingSellers: 'rim_market_admin_list_pending_sellers',
  pendingProducts: 'rim_market_admin_list_pending_products',
  reviewSeller: 'rim_market_admin_review_seller',
  moderateProduct: 'rim_market_admin_moderate_product',
  placeOrder: 'rim_market_place_order',
  shipOrder: 'rim_market_seller_ship_order_with_tracking',
  completeOrder: 'rim_market_complete_order',
  cancelOrder: 'rim_market_cancel_order',
  openDispute: 'rim_market_open_dispute',
  respondDispute: 'rim_market_respond_to_dispute',
  listDisputes: 'rim_market_admin_list_disputes',
  resolveDispute: 'rim_market_admin_resolve_dispute',
  createReview: 'rim_market_create_review',
  myOrders: 'rim_market_my_orders',
  productReviews: 'rim_market_product_reviews',
  sellerProducts: 'rim_market_seller_list_products',
  updateStock: 'rim_market_seller_update_stock',
  sellerDashboard: 'rim_market_seller_dashboard'
} as const);

export interface MarketplaceRpcResponse { readonly data: unknown; readonly error: unknown; }
export interface MarketplaceRpcClient {
  rpc(name: string, args?: Record<string, unknown>): PromiseLike<MarketplaceRpcResponse>;
}
export interface MarketplaceCreateProductRpcInput {
  readonly category: string; readonly name: string; readonly description: string; readonly brand: string | null;
  readonly currencyCode: string; readonly priceMinorUnits: string; readonly stockQuantity: number;
  readonly images: readonly string[]; readonly attributes: Readonly<Record<string, string>>;
  readonly ageRestriction: number; readonly requiresAgeVerification: boolean;
}

/** RPC-only adapter; all inventory, escrow and Ledger writes remain server-authoritative. */
export class MarketplaceRepository {
  private readonly client: MarketplaceRpcClient;

  constructor(client: MarketplaceRpcClient) {
    if (!client || typeof client.rpc !== 'function') throw new TypeError('Supabase RPC client is required.');
    this.client = client;
  }

  async call(name: string, args: Record<string, unknown> = {}): Promise<unknown> {
    const { data, error } = await this.client.rpc(name, args);
    if (error) throw error;
    return data;
  }

  registerSeller(input: { displayName: string; about: string }): Promise<unknown> {
    return this.call(RPC.registerSeller, { p_display_name: input.displayName, p_about: input.about });
  }

  createProduct(input: MarketplaceCreateProductRpcInput): Promise<unknown> {
    return this.call(RPC.createProduct, {
      p_category: input.category, p_name: input.name, p_description: input.description,
      p_brand: input.brand, p_currency_code: input.currencyCode, p_price_minor_units: input.priceMinorUnits,
      p_stock_quantity: input.stockQuantity, p_images: input.images, p_attributes: input.attributes,
      p_age_restriction: input.ageRestriction, p_requires_age_verification: input.requiresAgeVerification
    });
  }

  listProducts({ query = '', category = null, limit = 30, offset = 0 }: {
    readonly query?: string; readonly category?: string | null; readonly limit?: number; readonly offset?: number;
  } = {}): Promise<unknown> {
    return this.call(RPC.listProducts, { p_query: query, p_category: category, p_limit: limit, p_offset: offset });
  }

  listPendingSellers(limit = 50): Promise<unknown> { return this.call(RPC.pendingSellers, { p_limit: limit }); }
  listPendingProducts(limit = 50): Promise<unknown> { return this.call(RPC.pendingProducts, { p_limit: limit }); }

  reviewSeller(input: { sellerId: string; status: 'active' | 'suspended' }): Promise<unknown> {
    return this.call(RPC.reviewSeller, { p_seller_id: input.sellerId, p_status: input.status });
  }

  moderateProduct(input: { productId: string; status: 'active' | 'rejected'; note: string }): Promise<unknown> {
    return this.call(RPC.moderateProduct, { p_product_id: input.productId, p_status: input.status, p_note: input.note });
  }

  placeOrder(input: { productId: string; quantity: number; idempotencyKey: string }): Promise<unknown> {
    return this.call(RPC.placeOrder, { p_product_id: input.productId, p_quantity: input.quantity, p_idempotency_key: input.idempotencyKey });
  }

  shipOrder(input: { orderId: string; carrier: string; trackingNumber: string; trackingUrl: string | null }): Promise<unknown> {
    return this.call(RPC.shipOrder, {
      p_order_id: input.orderId, p_carrier: input.carrier,
      p_tracking_number: input.trackingNumber, p_tracking_url: input.trackingUrl
    });
  }

  completeOrder(id: string): Promise<unknown> { return this.call(RPC.completeOrder, { p_order_id: id }); }
  cancelOrder(id: string): Promise<unknown> { return this.call(RPC.cancelOrder, { p_order_id: id }); }

  openDispute(input: { orderId: string; reasonCode: string; details: string }): Promise<unknown> {
    return this.call(RPC.openDispute, { p_order_id: input.orderId, p_reason_code: input.reasonCode, p_details: input.details });
  }

  respondToDispute(input: { disputeId: string; response: string }): Promise<unknown> {
    return this.call(RPC.respondDispute, { p_dispute_id: input.disputeId, p_response: input.response });
  }

  async listDisputes(limit = 50): Promise<readonly unknown[]> {
    const data = await this.call(RPC.listDisputes, { p_limit: limit });
    return Array.isArray(data) ? data : [];
  }

  resolveDispute(input: { disputeId: string; decision: 'refund_buyer' | 'release_to_seller'; note: string }): Promise<unknown> {
    return this.call(RPC.resolveDispute, { p_dispute_id: input.disputeId, p_decision: input.decision, p_note: input.note });
  }

  createReview(input: { orderId: string; rating: number; body: string }): Promise<unknown> {
    return this.call(RPC.createReview, { p_order_id: input.orderId, p_rating: input.rating, p_body: input.body });
  }

  listProductReviews(input: { productId: string; limit?: number; offset?: number }): Promise<unknown> {
    return this.call(RPC.productReviews, { p_product_id: input.productId, p_limit: input.limit ?? 20, p_offset: input.offset ?? 0 });
  }

  listSellerProducts(limit = 50): Promise<unknown> { return this.call(RPC.sellerProducts, { p_limit: limit }); }

  updateStock(input: { productId: string; stockQuantity: number }): Promise<unknown> {
    return this.call(RPC.updateStock, { p_product_id: input.productId, p_stock_quantity: input.stockQuantity });
  }

  getSellerDashboard(): Promise<unknown> { return this.call(RPC.sellerDashboard, {}); }
  getMyOrders(limit = 50): Promise<unknown> { return this.call(RPC.myOrders, { p_limit: limit }); }
}
