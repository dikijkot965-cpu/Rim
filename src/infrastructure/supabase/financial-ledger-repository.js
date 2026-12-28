import { Err, Ok } from "../../core/result.js";
const RPC = Object.freeze({
  accounts: "rim_finance_my_accounts",
  currencies: "rim_finance_list_currencies",
  transactions: "rim_finance_my_transactions",
  holds: "rim_finance_my_holds",
  openWallet: "rim_finance_open_my_wallet",
  transfer: "rim_finance_transfer",
  createHold: "rim_finance_create_hold",
  releaseHold: "rim_finance_release_my_hold",
  createCurrency: "rim_finance_create_currency",
  createMyCurrency: "rim_finance_create_my_currency",
  myIssuedCurrencies: "rim_finance_my_issued_currencies",
  issueMyCurrency: "rim_finance_issue_my_currency",
  issue: "rim_finance_issue_to_user",
  markets: "rim_exchange_list_markets",
  orderBook: "rim_exchange_order_book",
  myOrders: "rim_exchange_my_orders",
  placeOrder: "rim_exchange_place_limit_order",
  cancelOrder: "rim_exchange_cancel_order",
  createMarket: "rim_exchange_create_market",
  paymentInstructions: "rim_finance_get_payment_instructions",
  createCashRequest: "rim_finance_create_cash_request",
  myCashRequests: "rim_finance_my_cash_requests",
  adminSetPaymentInstructions: "rim_finance_admin_set_payment_instructions",
  adminCashRequests: "rim_finance_admin_list_cash_requests",
  adminReviewCashRequest: "rim_finance_admin_review_cash_request"
});
class FinancialLedgerRepository {
  client;
  constructor(client) {
    if (!client || typeof client.rpc !== "function") throw new TypeError("Supabase RPC client is required.");
    this.client = client;
  }
  async call(name, args) {
    try {
      const { data, error } = await this.client.rpc(name, args);
      if (error) return Err(error);
      return Ok(data);
    } catch (error) {
      return Err(error);
    }
  }
  async getCurrencies() {
    const result = await this.call(RPC.currencies);
    if (!result.ok) throw result.error;
    return Array.isArray(result.value) ? result.value : [];
  }
  async getMyAccounts() {
    const result = await this.call(RPC.accounts);
    if (!result.ok) throw result.error;
    return Array.isArray(result.value) ? result.value : [];
  }
  async getMyTransactions(limit = 50) {
    const result = await this.call(RPC.transactions, { p_limit: limit });
    if (!result.ok) throw result.error;
    return Array.isArray(result.value) ? result.value : [];
  }
  async getMyHolds() {
    const result = await this.call(RPC.holds);
    if (!result.ok) throw result.error;
    return Array.isArray(result.value) ? result.value : [];
  }
  async openWallet(currencyCode) {
    const result = await this.call(RPC.openWallet, { p_currency_code: currencyCode });
    if (!result.ok) throw result.error;
    return result.value;
  }
  async transfer({ recipientUserId, currencyCode, amountMinorUnits, idempotencyKey }) {
    const result = await this.call(RPC.transfer, {
      p_recipient_user_id: recipientUserId,
      p_currency_code: currencyCode,
      p_amount_minor_units: String(amountMinorUnits),
      p_idempotency_key: idempotencyKey
    });
    if (!result.ok) throw result.error;
    return result.value;
  }
  async createHold({ currencyCode, amountMinorUnits, idempotencyKey, expiresAt }) {
    const result = await this.call(RPC.createHold, {
      p_currency_code: currencyCode,
      p_amount_minor_units: String(amountMinorUnits),
      p_idempotency_key: idempotencyKey,
      p_expires_at: expiresAt
    });
    if (!result.ok) throw result.error;
    return result.value;
  }
  async releaseHold(holdId) {
    const result = await this.call(RPC.releaseHold, { p_hold_id: holdId });
    if (!result.ok) throw result.error;
    return result.value;
  }
  async createCurrency({ currencyCode, name, symbol, fractionDigits, maxSupplyMinorUnits }) {
    const result = await this.call(RPC.createCurrency, {
      p_currency_code: currencyCode,
      p_name: name,
      p_symbol: symbol,
      p_fraction_digits: fractionDigits,
      p_max_supply_minor_units: maxSupplyMinorUnits
    });
    if (!result.ok) throw result.error;
    return result.value;
  }
  async createMyCurrency({ currencyCode, name, symbol, fractionDigits, maxSupplyMinorUnits }) {
    const result = await this.call(RPC.createMyCurrency, {
      p_currency_code: currencyCode,
      p_name: name,
      p_symbol: symbol,
      p_fraction_digits: fractionDigits,
      p_max_supply_minor_units: maxSupplyMinorUnits
    });
    if (!result.ok) throw result.error;
    return result.value;
  }
  async getMyIssuedCurrencies() {
    const result = await this.call(RPC.myIssuedCurrencies);
    if (!result.ok) throw result.error;
    return Array.isArray(result.value) ? result.value : [];
  }
  async issueMyCurrency({ userId, currencyCode, amountMinorUnits, idempotencyKey }) {
    const result = await this.call(RPC.issueMyCurrency, {
      p_user_id: userId,
      p_currency_code: currencyCode,
      p_amount_minor_units: amountMinorUnits,
      p_idempotency_key: idempotencyKey
    });
    if (!result.ok) throw result.error;
    return result.value;
  }
  async issueToUser({ userId, currencyCode, amountMinorUnits, idempotencyKey }) {
    const result = await this.call(RPC.issue, {
      p_user_id: userId,
      p_currency_code: currencyCode,
      p_amount_minor_units: amountMinorUnits,
      p_idempotency_key: idempotencyKey
    });
    if (!result.ok) throw result.error;
    return result.value;
  }
  async getPaymentInstructions() {
    const result = await this.call(RPC.paymentInstructions);
    if (!result.ok) throw result.error;
    return Array.isArray(result.value) ? result.value : [];
  }
  async createCashRequest({ direction, currencyCode, amountMinorUnits, method, payoutDetails, idempotencyKey }) {
    const result = await this.call(RPC.createCashRequest, {
      p_direction: direction,
      p_currency_code: currencyCode,
      p_amount_minor_units: amountMinorUnits,
      p_method: method,
      p_payout_details: payoutDetails,
      p_idempotency_key: idempotencyKey
    });
    if (!result.ok) throw result.error;
    return result.value;
  }
  async getMyCashRequests(limit = 30) {
    const result = await this.call(RPC.myCashRequests, { p_limit: limit });
    if (!result.ok) throw result.error;
    return Array.isArray(result.value) ? result.value : [];
  }
  async adminSetPaymentInstructions({ currencyCode, method, details, recipientLabel }) {
    const result = await this.call(RPC.adminSetPaymentInstructions, {
      p_currency_code: currencyCode,
      p_method: method,
      p_details: details,
      p_recipient_label: recipientLabel
    });
    if (!result.ok) throw result.error;
    return result.value;
  }
  async adminListCashRequests({ status, limit }) {
    const result = await this.call(RPC.adminCashRequests, { p_status: status, p_limit: limit });
    if (!result.ok) throw result.error;
    return Array.isArray(result.value) ? result.value : [];
  }
  async adminReviewCashRequest({ requestId, decision, adminNote, externalReference }) {
    const result = await this.call(RPC.adminReviewCashRequest, {
      p_request_id: requestId,
      p_decision: decision,
      p_admin_note: adminNote,
      p_external_reference: externalReference
    });
    if (!result.ok) throw result.error;
    return result.value;
  }
  async getMarkets() {
    const result = await this.call(RPC.markets);
    if (!result.ok) throw result.error;
    return Array.isArray(result.value) ? result.value : [];
  }
  async getOrderBook(marketId, depth = 20) {
    const result = await this.call(RPC.orderBook, { p_market_id: marketId, p_depth: depth });
    if (!result.ok) throw result.error;
    return result.value || { bids: [], asks: [], recent_trades: [] };
  }
  async getMyOrders(limit = 50) {
    const result = await this.call(RPC.myOrders, { p_limit: limit });
    if (!result.ok) throw result.error;
    return Array.isArray(result.value) ? result.value : [];
  }
  async placeLimitOrder({ marketId, side, limitPriceMinorUnits, quantityMinorUnits, idempotencyKey, expiresAt = null }) {
    const result = await this.call(RPC.placeOrder, {
      p_market_id: marketId,
      p_side: side,
      p_limit_price_minor_units: limitPriceMinorUnits,
      p_quantity_minor_units: quantityMinorUnits,
      p_idempotency_key: idempotencyKey,
      p_expires_at: expiresAt
    });
    if (!result.ok) throw result.error;
    return result.value;
  }
  async cancelOrder(orderId) {
    const result = await this.call(RPC.cancelOrder, { p_order_id: orderId });
    if (!result.ok) throw result.error;
    return result.value;
  }
  async createMarket({ baseCurrencyCode, quoteCurrencyCode }) {
    const result = await this.call(RPC.createMarket, {
      p_base_currency_code: baseCurrencyCode,
      p_quote_currency_code: quoteCurrencyCode
    });
    if (!result.ok) throw result.error;
    return result.value;
  }
}
export {
  FinancialLedgerRepository
};
