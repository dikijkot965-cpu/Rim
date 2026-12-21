/** RPC-only adapter for RCB monetary-policy decisions and public policy history. */
export class CentralBankPolicyRepository {
  constructor(client) {
    if (!client || typeof client.rpc !== 'function') throw new TypeError('A Supabase RPC client is required.');
    this.client = client;
  }

  async #rpc(name, args) {
    const { data, error } = await this.client.rpc(name, args);
    if (error) throw error;
    return data;
  }

  recordPolicyDecision(input) {
    return this.#rpc('rim_rcb_record_policy_decision', {
      p_currency_code: input.currencyCode,
      p_policy_rate_basis_points: input.policyRateBasisPoints,
      p_reserve_ratio_basis_points: input.reserveRatioBasisPoints,
      p_deposit_facility_rate_basis_points: input.depositFacilityRateBasisPoints,
      p_lending_facility_rate_basis_points: input.lendingFacilityRateBasisPoints,
      p_effective_at: input.effectiveAt,
      p_reason: input.reason,
      p_idempotency_key: input.idempotencyKey
    });
  }

  setOfficial({ userId, role, active, reason }) {
    return this.#rpc('rim_rcb_set_official', {
      p_user_id: userId,
      p_role: role,
      p_active: active,
      p_reason: reason
    });
  }

  canManageOfficials() {
    return this.#rpc('rim_rcb_can_manage_officials');
  }

  canRecordPolicy() {
    return this.#rpc('rim_rcb_can_record_policy');
  }

  listPolicyHistory(currencyCode, limit = 50) {
    return this.#rpc('rim_rcb_policy_history', {
      p_currency_code: currencyCode,
      p_limit: limit
    });
  }
}
