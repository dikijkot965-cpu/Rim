import { Err, Ok } from '../../core/result.js';

const RPC = Object.freeze({
  accounts: 'rim_finance_my_accounts',
  transactions: 'rim_finance_my_transactions',
  openWallet: 'rim_finance_open_my_wallet',
  transfer: 'rim_finance_transfer',
  createHold: 'rim_finance_create_hold',
  releaseHold: 'rim_finance_release_my_hold',
  createCurrency: 'rim_finance_create_currency',
  issue: 'rim_finance_issue_to_user'
});

/** Supabase RPC adapter. No client-side table writes are permitted. */
export class FinancialLedgerRepository {
  constructor(client) {
    if (!client || typeof client.rpc !== 'function') throw new TypeError('Supabase RPC client is required.');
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

  async openWallet(currencyCode) {
    const result = await this.call(RPC.openWallet, { p_currency_code: currencyCode });
    if (!result.ok) throw result.error;
    return result.value;
  }

  async transfer({ recipientUserId, currencyCode, amountMinorUnits, idempotencyKey }) {
    const result = await this.call(RPC.transfer, {
      p_recipient_user_id: recipientUserId,
      p_currency_code: currencyCode,
      p_amount_minor_units: amountMinorUnits,
      p_idempotency_key: idempotencyKey
    });
    if (!result.ok) throw result.error;
    return result.value;
  }

  async createHold({ currencyCode, amountMinorUnits, idempotencyKey, expiresAt }) {
    const result = await this.call(RPC.createHold, {
      p_currency_code: currencyCode,
      p_amount_minor_units: amountMinorUnits,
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
}
