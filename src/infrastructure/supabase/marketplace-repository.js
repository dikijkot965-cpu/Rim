const RPC = Object.freeze({
  registerSeller: "rim_market_register_seller",
  createProduct: "rim_market_create_product",
  listProducts: "rim_market_list_products",
  pendingSellers: "rim_market_admin_list_pending_sellers",
  pendingProducts: "rim_market_admin_list_pending_products",
  reviewSeller: "rim_market_admin_review_seller",
  moderateProduct: "rim_market_admin_moderate_product",
  placeOrder: "rim_market_place_order",
  shipOrder: "rim_market_seller_ship_order_with_tracking",
  completeOrder: "rim_market_complete_order",
  cancelOrder: "rim_market_cancel_order",
  openDispute: "rim_market_open_dispute",
  respondDispute: "rim_market_respond_to_dispute",
  listDisputes: "rim_market_admin_list_disputes",
  resolveDispute: "rim_market_admin_resolve_dispute",
  createReview: "rim_market_create_review",
  myOrders: "rim_market_my_orders",
  productReviews: "rim_market_product_reviews",
  sellerProducts: "rim_market_seller_list_products",
  updateStock: "rim_market_seller_update_stock",
  sellerDashboard: "rim_market_seller_dashboard"
});
class MarketplaceRepository {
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
  registerSeller(input) {
    return this.call(RPC.registerSeller, { p_display_name: input.displayName, p_about: input.about });
  }
  createProduct(input) {
    return this.call(RPC.createProduct, {
      p_category: input.category,
      p_name: input.name,
      p_description: input.description,
      p_brand: input.brand,
      p_currency_code: input.currencyCode,
      p_price_minor_units: input.priceMinorUnits,
      p_stock_quantity: input.stockQuantity,
      p_images: input.images,
      p_attributes: input.attributes,
      p_age_restriction: input.ageRestriction,
      p_requires_age_verification: input.requiresAgeVerification
    });
  }
  listProducts({ query = "", category = null, limit = 30, offset = 0 } = {}) {
    return this.call(RPC.listProducts, { p_query: query, p_category: category, p_limit: limit, p_offset: offset });
  }
  listPendingSellers(limit = 50) {
    return this.call(RPC.pendingSellers, { p_limit: limit });
  }
  listPendingProducts(limit = 50) {
    return this.call(RPC.pendingProducts, { p_limit: limit });
  }
  reviewSeller(input) {
    return this.call(RPC.reviewSeller, { p_seller_id: input.sellerId, p_status: input.status });
  }
  moderateProduct(input) {
    return this.call(RPC.moderateProduct, { p_product_id: input.productId, p_status: input.status, p_note: input.note });
  }
  placeOrder(input) {
    return this.call(RPC.placeOrder, { p_product_id: input.productId, p_quantity: input.quantity, p_idempotency_key: input.idempotencyKey });
  }
  shipOrder(input) {
    return this.call(RPC.shipOrder, {
      p_order_id: input.orderId,
      p_carrier: input.carrier,
      p_tracking_number: input.trackingNumber,
      p_tracking_url: input.trackingUrl
    });
  }
  completeOrder(id) {
    return this.call(RPC.completeOrder, { p_order_id: id });
  }
  cancelOrder(id) {
    return this.call(RPC.cancelOrder, { p_order_id: id });
  }
  openDispute(input) {
    return this.call(RPC.openDispute, { p_order_id: input.orderId, p_reason_code: input.reasonCode, p_details: input.details });
  }
  respondToDispute(input) {
    return this.call(RPC.respondDispute, { p_dispute_id: input.disputeId, p_response: input.response });
  }
  async listDisputes(limit = 50) {
    const data = await this.call(RPC.listDisputes, { p_limit: limit });
    return Array.isArray(data) ? data : [];
  }
  resolveDispute(input) {
    return this.call(RPC.resolveDispute, { p_dispute_id: input.disputeId, p_decision: input.decision, p_note: input.note });
  }
  createReview(input) {
    return this.call(RPC.createReview, { p_order_id: input.orderId, p_rating: input.rating, p_body: input.body });
  }
  listProductReviews(input) {
    return this.call(RPC.productReviews, { p_product_id: input.productId, p_limit: input.limit ?? 20, p_offset: input.offset ?? 0 });
  }
  listSellerProducts(limit = 50) {
    return this.call(RPC.sellerProducts, { p_limit: limit });
  }
  updateStock(input) {
    return this.call(RPC.updateStock, { p_product_id: input.productId, p_stock_quantity: input.stockQuantity });
  }
  getSellerDashboard() {
    return this.call(RPC.sellerDashboard, {});
  }
  getMyOrders(limit = 50) {
    return this.call(RPC.myOrders, { p_limit: limit });
  }
}
export {
  MarketplaceRepository
};
