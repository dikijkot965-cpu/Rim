import { Err, Ok } from '../../core/result.js';
import type { Result } from '../../core/result.js';
import type { FinancialRepository } from '../../application/financial-core-service.js';

const RPC = Object.freeze({
  accounts: 'rim_finance_my_accounts',
  currencies: 'rim_finance_list_currencies',
  transactions: 'rim_finance_my_transactions',
  holds: 'rim_finance_my_holds',
  openWallet: 'rim_finance_open_my_wallet',
  transfer: 'rim_finance_transfer',
  createHold: 'rim_finance_create_hold',
  releaseHold: 'rim_finance_release_my_hold',
  createCurrency: 'rim_finance_create_currency',
  createMyCurrency: 'rim_finance_create_my_currency',
  myIssuedCurrencies: 'rim_finance_my_issued_currencies',
  issueMyCurrency: 'rim_finance_issue_my_currency',
  issue: 'rim_finance_issue_to_user',
  markets: 'rim_exchange_list_markets',
  orderBook: 'rim_exchange_order_book',
  myOrders: 'rim_exchange_my_orders',
  placeOrder: 'rim_exchange_place_limit_order',
  cancelOrder: 'rim_exchange_cancel_order',
  createMarket: 'rim_exchange_create_market',
  paymentInstructions: 'rim_finance_get_payment_instructions',
  createCashRequest: 'rim_finance_create_cash_request',
  myCashRequests: 'rim_finance_my_cash_requests',
  adminSetPaymentInstructions: 'rim_finance_admin_set_payment_instructions',
  adminCashRequests: 'rim_finance_admin_list_cash_requests',
  adminReviewCashRequest: 'rim_finance_admin_review_cash_request'
} as const);

export interface FinancialSupabaseResponse {
  readonly data: unknown;
  readonly error: unknown;
}
export interface FinancialRpcClient {
  rpc(name: string, args?: Record<string, unknown>): PromiseLike<FinancialSupabaseResponse>;
}
export type FinancialOrderSide = 'buy' | 'sell';
export type FinancialCashDirection = 'deposit' | 'withdrawal';
export type FinancialCashMethod = 'bank_transfer' | 'phone_transfer';
export type FinancialCashStatus = 'pending' | 'rejected' | 'settled' | 'all';
export type FinancialCashDecision = 'settle' | 'reject';
export type FinancialMinorInput = bigint | string;

export interface FinancialTransferInput {
  readonly recipientUserId: string;
  readonly currencyCode: string;
  readonly amountMinorUnits: FinancialMinorInput;
  readonly idempotencyKey: string;
}
export interface FinancialHoldInput {
  readonly currencyCode: string;
  readonly amountMinorUnits: FinancialMinorInput;
  readonly idempotencyKey: string;
  readonly expiresAt: string;
}
export interface FinancialCurrencyInput {
  readonly currencyCode: string;
  readonly name: string;
  readonly symbol: string;
  readonly fractionDigits: number;
  readonly maxSupplyMinorUnits: string | null;
}
export interface FinancialCurrencyIssueInput {
  readonly userId: string;
  readonly currencyCode: string;
  readonly amountMinorUnits: string;
  readonly idempotencyKey: string;
}
export interface FinancialCashRequestInput {
  readonly direction: FinancialCashDirection;
  readonly currencyCode: 'RUB-RIM';
  readonly amountMinorUnits: string;
  readonly method: FinancialCashMethod;
  readonly payoutDetails: string;
  readonly idempotencyKey: string;
}
export interface FinancialPaymentInstructionsInput {
  readonly currencyCode: 'RUB-RIM';
  readonly method: FinancialCashMethod;
  readonly details: string;
  readonly recipientLabel: string;
}
export interface FinancialAdminCashListInput {
  readonly status: FinancialCashStatus;
  readonly limit: number;
}
export interface FinancialAdminCashReviewInput {
  readonly requestId: string;
  readonly decision: FinancialCashDecision;
  readonly adminNote: string;
  readonly externalReference: string;
}
export interface FinancialLimitOrderInput {
  readonly marketId: string;
  readonly side: FinancialOrderSide;
  readonly limitPriceMinorUnits: string;
  readonly quantityMinorUnits: string;
  readonly idempotencyKey: string;
  readonly expiresAt?: string | null;
}
export interface FinancialMarketInput {
  readonly baseCurrencyCode: string;
  readonly quoteCurrencyCode: string;
}

/** Supabase RPC adapter. No client-side table writes are permitted. */
export class FinancialLedgerRepository implements FinancialRepository {
  private readonly client: FinancialRpcClient;

  constructor(client: FinancialRpcClient) {
    if (!client || typeof client.rpc !== 'function') throw new TypeError('Supabase RPC client is required.');
    this.client = client;
  }

  async call(name: string, args?: Record<string, unknown>): Promise<Result<unknown, unknown>> {
    try {
      const { data, error } = await this.client.rpc(name, args);
      if (error) return Err(error);
      return Ok(data);
    } catch (error) {
      return Err(error);
    }
  }

  async getCurrencies(): Promise<unknown[]> {
    const result = await this.call(RPC.currencies);
    if (!result.ok) throw result.error;
    return Array.isArray(result.value) ? result.value : [];
  }

  async getMyAccounts(): Promise<unknown[]> {
    const result = await this.call(RPC.accounts);
    if (!result.ok) throw result.error;
    return Array.isArray(result.value) ? result.value : [];
  }

  async getMyTransactions(limit = 50): Promise<unknown[]> {
    const result = await this.call(RPC.transactions, { p_limit: limit });
    if (!result.ok) throw result.error;
    return Array.isArray(result.value) ? result.value : [];
  }

  async getMyHolds(): Promise<unknown[]> {
    const result = await this.call(RPC.holds);
    if (!result.ok) throw result.error;
    return Array.isArray(result.value) ? result.value : [];
  }

  async openWallet(currencyCode: string): Promise<unknown> {
    const result = await this.call(RPC.openWallet, { p_currency_code: currencyCode });
    if (!result.ok) throw result.error;
    return result.value;
  }

  async transfer({ recipientUserId, currencyCode, amountMinorUnits, idempotencyKey }: FinancialTransferInput): Promise<unknown> {
    const result = await this.call(RPC.transfer, {
      p_recipient_user_id: recipientUserId,
      p_currency_code: currencyCode,
      p_amount_minor_units: String(amountMinorUnits),
      p_idempotency_key: idempotencyKey
    });
    if (!result.ok) throw result.error;
    return result.value;
  }

  async createHold({ currencyCode, amountMinorUnits, idempotencyKey, expiresAt }: FinancialHoldInput): Promise<unknown> {
    const result = await this.call(RPC.createHold, {
      p_currency_code: currencyCode,
      p_amount_minor_units: String(amountMinorUnits),
      p_idempotency_key: idempotencyKey,
      p_expires_at: expiresAt
    });
    if (!result.ok) throw result.error;
    return result.value;
  }

  async releaseHold(holdId: string): Promise<unknown> {
    const result = await this.call(RPC.releaseHold, { p_hold_id: holdId });
    if (!result.ok) throw result.error;
    return result.value;
  }

  async createCurrency({ currencyCode, name, symbol, fractionDigits, maxSupplyMinorUnits }: FinancialCurrencyInput): Promise<unknown> {
    const result = await this.call(RPC.createCurrency, {
      p_currency_code: currencyCode, p_name: name, p_symbol: symbol,
      p_fraction_digits: fractionDigits, p_max_supply_minor_units: maxSupplyMinorUnits
    });
    if (!result.ok) throw result.error;
    return result.value;
  }

  async createMyCurrency({ currencyCode, name, symbol, fractionDigits, maxSupplyMinorUnits }: FinancialCurrencyInput): Promise<unknown> {
    const result = await this.call(RPC.createMyCurrency, {
      p_currency_code: currencyCode, p_name: name, p_symbol: symbol,
      p_fraction_digits: fractionDigits, p_max_supply_minor_units: maxSupplyMinorUnits
    });
    if (!result.ok) throw result.error;
    return result.value;
  }

  async getMyIssuedCurrencies(): Promise<unknown[]> {
    const result = await this.call(RPC.myIssuedCurrencies);
    if (!result.ok) throw result.error;
    return Array.isArray(result.value) ? result.value : [];
  }

  async issueMyCurrency({ userId, currencyCode, amountMinorUnits, idempotencyKey }: FinancialCurrencyIssueInput): Promise<unknown> {
    const result = await this.call(RPC.issueMyCurrency, {
      p_user_id: userId, p_currency_code: currencyCode,
      p_amount_minor_units: amountMinorUnits, p_idempotency_key: idempotencyKey
    });
    if (!result.ok) throw result.error;
    return result.value;
  }

  async issueToUser({ userId, currencyCode, amountMinorUnits, idempotencyKey }: FinancialCurrencyIssueInput): Promise<unknown> {
    const result = await this.call(RPC.issue, {
      p_user_id: userId, p_currency_code: currencyCode,
      p_amount_minor_units: amountMinorUnits, p_idempotency_key: idempotencyKey
    });
    if (!result.ok) throw result.error;
    return result.value;
  }

  async getPaymentInstructions(): Promise<unknown[]> {
    const result = await this.call(RPC.paymentInstructions);
    if (!result.ok) throw result.error;
    return Array.isArray(result.value) ? result.value : [];
  }

  async createCashRequest({ direction, currencyCode, amountMinorUnits, method, payoutDetails, idempotencyKey }: FinancialCashRequestInput): Promise<unknown> {
    const result = await this.call(RPC.createCashRequest, {
      p_direction: direction, p_currency_code: currencyCode, p_amount_minor_units: amountMinorUnits,
      p_method: method, p_payout_details: payoutDetails, p_idempotency_key: idempotencyKey
    });
    if (!result.ok) throw result.error;
    return result.value;
  }

  async getMyCashRequests(limit = 30): Promise<unknown[]> {
    const result = await this.call(RPC.myCashRequests, { p_limit: limit });
    if (!result.ok) throw result.error;
    return Array.isArray(result.value) ? result.value : [];
  }

  async adminSetPaymentInstructions({ currencyCode, method, details, recipientLabel }: FinancialPaymentInstructionsInput): Promise<unknown> {
    const result = await this.call(RPC.adminSetPaymentInstructions, {
      p_currency_code: currencyCode, p_method: method, p_details: details, p_recipient_label: recipientLabel
    });
    if (!result.ok) throw result.error;
    return result.value;
  }

  async adminListCashRequests({ status, limit }: FinancialAdminCashListInput): Promise<unknown[]> {
    const result = await this.call(RPC.adminCashRequests, { p_status: status, p_limit: limit });
    if (!result.ok) throw result.error;
    return Array.isArray(result.value) ? result.value : [];
  }

  async adminReviewCashRequest({ requestId, decision, adminNote, externalReference }: FinancialAdminCashReviewInput): Promise<unknown> {
    const result = await this.call(RPC.adminReviewCashRequest, {
      p_request_id: requestId, p_decision: decision,
      p_admin_note: adminNote, p_external_reference: externalReference
    });
    if (!result.ok) throw result.error;
    return result.value;
  }

  async getMarkets(): Promise<unknown[]> {
    const result = await this.call(RPC.markets);
    if (!result.ok) throw result.error;
    return Array.isArray(result.value) ? result.value : [];
  }

  async getOrderBook(marketId: string, depth = 20): Promise<unknown> {
    const result = await this.call(RPC.orderBook, { p_market_id: marketId, p_depth: depth });
    if (!result.ok) throw result.error;
    return result.value || { bids: [], asks: [], recent_trades: [] };
  }

  async getMyOrders(limit = 50): Promise<unknown[]> {
    const result = await this.call(RPC.myOrders, { p_limit: limit });
    if (!result.ok) throw result.error;
    return Array.isArray(result.value) ? result.value : [];
  }

  async placeLimitOrder({ marketId, side, limitPriceMinorUnits, quantityMinorUnits, idempotencyKey, expiresAt = null }: FinancialLimitOrderInput): Promise<unknown> {
    const result = await this.call(RPC.placeOrder, {
      p_market_id: marketId, p_side: side, p_limit_price_minor_units: limitPriceMinorUnits,
      p_quantity_minor_units: quantityMinorUnits, p_idempotency_key: idempotencyKey, p_expires_at: expiresAt
    });
    if (!result.ok) throw result.error;
    return result.value;
  }

  async cancelOrder(orderId: string): Promise<unknown> {
    const result = await this.call(RPC.cancelOrder, { p_order_id: orderId });
    if (!result.ok) throw result.error;
    return result.value;
  }

  async createMarket({ baseCurrencyCode, quoteCurrencyCode }: FinancialMarketInput): Promise<unknown> {
    const result = await this.call(RPC.createMarket, {
      p_base_currency_code: baseCurrencyCode, p_quote_currency_code: quoteCurrencyCode
    });
    if (!result.ok) throw result.error;
    return result.value;
  }
}
