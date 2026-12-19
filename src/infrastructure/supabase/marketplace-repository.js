const RPC=Object.freeze({
  registerSeller:'rim_market_register_seller',createProduct:'rim_market_create_product',
  listProducts:'rim_market_list_products',pendingSellers:'rim_market_admin_list_pending_sellers',
  pendingProducts:'rim_market_admin_list_pending_products',reviewSeller:'rim_market_admin_review_seller',
  moderateProduct:'rim_market_admin_moderate_product',placeOrder:'rim_market_place_order',
  shipOrder:'rim_market_seller_ship_order',completeOrder:'rim_market_complete_order',
  createReview:'rim_market_create_review',myOrders:'rim_market_my_orders'
});

/** RPC-only adapter. Product, inventory and payment writes remain server-authoritative. */
export class MarketplaceRepository {
  constructor(client){if(!client||typeof client.rpc!=='function')throw new TypeError('Supabase RPC client is required.');this.client=client;}
  async call(name,args={}){const {data,error}=await this.client.rpc(name,args);if(error)throw error;return data;}
  registerSeller({displayName,about}){return this.call(RPC.registerSeller,{p_display_name:displayName,p_about:about});}
  createProduct(input){return this.call(RPC.createProduct,{
    p_category:input.category,p_name:input.name,p_description:input.description,p_brand:input.brand,
    p_currency_code:input.currencyCode,p_price_minor_units:input.priceMinorUnits,p_stock_quantity:input.stockQuantity,
    p_images:input.images,p_attributes:input.attributes,p_age_restriction:input.ageRestriction,
    p_requires_age_verification:input.requiresAgeVerification
  });}
  listProducts({query='',category=null,limit=30,offset=0}={}){return this.call(RPC.listProducts,{p_query:query,p_category:category,p_limit:limit,p_offset:offset});}
  listPendingSellers(limit=50){return this.call(RPC.pendingSellers,{p_limit:limit});}
  listPendingProducts(limit=50){return this.call(RPC.pendingProducts,{p_limit:limit});}
  reviewSeller({sellerId,status}){return this.call(RPC.reviewSeller,{p_seller_id:sellerId,p_status:status});}
  moderateProduct({productId,status,note}){return this.call(RPC.moderateProduct,{p_product_id:productId,p_status:status,p_note:note});}
  placeOrder({productId,quantity,idempotencyKey}){return this.call(RPC.placeOrder,{p_product_id:productId,p_quantity:quantity,p_idempotency_key:idempotencyKey});}
  shipOrder(orderId){return this.call(RPC.shipOrder,{p_order_id:orderId});}
  completeOrder(orderId){return this.call(RPC.completeOrder,{p_order_id:orderId});}
  createReview({orderId,rating,body}){return this.call(RPC.createReview,{p_order_id:orderId,p_rating:rating,p_body:body});}
  getMyOrders(limit=50){return this.call(RPC.myOrders,{p_limit:limit});}
}
