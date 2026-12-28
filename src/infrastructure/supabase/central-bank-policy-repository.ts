import type { RecordPolicyDecisionInput, SetRcbOfficialInput } from '../../application/central-bank-policy-service.js';

/** Minimal structural contract for Supabase's RPC-only client surface. */
export interface SupabaseRpcResponse {
  readonly data: unknown;
  readonly error: unknown;
}

export interface SupabaseRpcClient {
  rpc(name: string, args?: Record<string, unknown>): PromiseLike<SupabaseRpcResponse>;
}

/** RPC-only adapter; private RCB tables are never read or mutated directly. */
export class CentralBankPolicyRepository {
  private readonly client: SupabaseRpcClient;

  constructor(client: SupabaseRpcClient) {
    if (!client || typeof client.rpc !== 'function') {
      throw new TypeError('A Supabase RPC client is required.');
    }
    this.client = client;
  }

  async #rpc(name: string, args?: Record<string, unknown>): Promise<unknown> {
    const { data, error } = await this.client.rpc(name, args);
    if (error) throw error;
    return data;
  }

  recordPolicyDecision(input: RecordPolicyDecisionInput): Promise<unknown> {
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

  setOfficial(input: SetRcbOfficialInput): Promise<unknown> {
    return this.#rpc('rim_rcb_set_official', {
      p_user_id: input.userId,
      p_role: input.role,
      p_active: input.active,
      p_reason: input.reason
    });
  }

  canManageOfficials(): Promise<unknown> {
    return this.#rpc('rim_rcb_can_manage_officials');
  }

  canRecordPolicy(): Promise<unknown> {
    return this.#rpc('rim_rcb_can_record_policy');
  }

  listPolicyHistory(currencyCode: string, limit = 50): Promise<unknown> {
    return this.#rpc('rim_rcb_policy_history', {
      p_currency_code: currencyCode,
      p_limit: limit
    });
  }
}
