import type { BankingProductStatus } from '../../domain/banking.js';
import type {
  AddBankMemberInput,
  BankDepositProductRecord,
  BankLoanProductRecord,
  BankProductType,
  BankStaffRole,
  BankStatus,
  LoanApplicationDecision,
  SetBankProductStatusInput
} from '../../application/banking-service.js';
import type { SupabaseRpcResponse, SupabaseRpcClient } from './central-bank-policy-repository.js';

export interface BankingRpcClient extends SupabaseRpcClient {}

/** RPC-only repository for the private bank directory and product catalogues. */
export class BankingRepository {
  private readonly client: BankingRpcClient;

  constructor(client: BankingRpcClient) {
    if (!client || typeof client.rpc !== 'function') throw new TypeError('A Supabase RPC client is required.');
    this.client = client;
  }

  async #rpc(name: string, args: Record<string, unknown> = {}): Promise<unknown> {
    const { data, error }: SupabaseRpcResponse = await this.client.rpc(name, args);
    if (error) throw error;
    return data;
  }

  createBank(input: { name: string; shortName: string; description?: string }): Promise<unknown> {
    return this.#rpc('rim_bank_create', { p_name: input.name, p_short_name: input.shortName, p_description: input.description ?? '' });
  }
  listBanks(): Promise<unknown> { return this.#rpc('rim_bank_list'); }
  listAdminBanks(): Promise<unknown> { return this.#rpc('rim_bank_admin_list'); }
  getMyBanks(): Promise<unknown> { return this.#rpc('rim_bank_my_banks'); }
  addMember(input: AddBankMemberInput): Promise<unknown> {
    return this.#rpc('rim_bank_add_member', { p_bank_id: input.bankId, p_user_id: input.userId, p_role: input.role });
  }
  listMembers(bankId: string): Promise<unknown> { return this.#rpc('rim_bank_list_members', { p_bank_id: bankId }); }
  setBankStatus(input: { bankId: string; status: BankStatus }): Promise<unknown> {
    return this.#rpc('rim_bank_set_status', { p_bank_id: input.bankId, p_status: input.status });
  }
  createDepositProduct(input: BankDepositProductRecord): Promise<unknown> {
    return this.#rpc('rim_bank_create_deposit_product', {
      p_bank_id: input.bankId, p_name: input.name, p_currency_code: input.currencyCode,
      p_minimum_principal_minor_units: input.minimumPrincipalMinorUnits.toString(),
      p_maximum_principal_minor_units: input.maximumPrincipalMinorUnits.toString(),
      p_annual_rate_basis_points: input.annualRateBasisPoints, p_term_days: input.termDays,
      p_day_count_basis: input.dayCountBasis, p_compounding: input.compounding,
      p_early_withdrawal_allowed: input.earlyWithdrawalAllowed,
      p_early_withdrawal_penalty_basis_points: input.earlyWithdrawalPenaltyBasisPoints
    });
  }
  createLoanProduct(input: BankLoanProductRecord): Promise<unknown> {
    return this.#rpc('rim_bank_create_loan_product', {
      p_bank_id: input.bankId, p_name: input.name, p_currency_code: input.currencyCode,
      p_minimum_principal_minor_units: input.minimumPrincipalMinorUnits.toString(),
      p_maximum_principal_minor_units: input.maximumPrincipalMinorUnits.toString(),
      p_annual_rate_basis_points: input.annualRateBasisPoints, p_term_months: input.termMonths,
      p_repayment_method: input.repaymentMethod, p_origination_fee_basis_points: input.originationFeeBasisPoints,
      p_early_repayment_allowed: input.earlyRepaymentAllowed, p_late_fee_basis_points: input.lateFeeBasisPoints,
      p_maximum_late_fee_minor_units: input.maximumLateFeeMinorUnits.toString()
    });
  }
  setProductStatus(input: SetBankProductStatusInput): Promise<unknown> {
    return this.#rpc('rim_bank_set_product_status', {
      p_product_id: input.productId, p_product_type: input.productType, p_status: input.status
    });
  }
  listDepositProducts(bankId: string): Promise<unknown> { return this.#rpc('rim_bank_list_deposit_products', { p_bank_id: bankId }); }
  listLoanProducts(bankId: string): Promise<unknown> { return this.#rpc('rim_bank_list_loan_products', { p_bank_id: bankId }); }
  getAudit(bankId: string, limit = 50): Promise<unknown> { return this.#rpc('rim_bank_audit', { p_bank_id: bankId, p_limit: limit }); }

  openDeposit(input: { productId: string; amountMinorUnits: bigint; idempotencyKey: string }): Promise<unknown> {
    return this.#rpc('rim_bank_open_deposit', {
      p_product_id: input.productId, p_amount_minor_units: input.amountMinorUnits.toString(), p_idempotency_key: input.idempotencyKey
    });
  }
  listMyDeposits(): Promise<unknown> { return this.#rpc('rim_bank_my_deposits'); }
  closeDeposit(input: { contractId: string; idempotencyKey: string }): Promise<unknown> {
    return this.#rpc('rim_bank_close_deposit', { p_contract_id: input.contractId, p_idempotency_key: input.idempotencyKey });
  }
  applyForLoan(input: { productId: string; amountMinorUnits: bigint; firstDueAt: string; idempotencyKey: string }): Promise<unknown> {
    return this.#rpc('rim_bank_apply_for_loan', {
      p_product_id: input.productId, p_amount_minor_units: input.amountMinorUnits.toString(),
      p_first_due_at: input.firstDueAt, p_idempotency_key: input.idempotencyKey
    });
  }
  listMyLoanApplications(): Promise<unknown> { return this.#rpc('rim_bank_my_loan_applications'); }
  listLoanApplications(bankId: string): Promise<unknown> { return this.#rpc('rim_bank_list_loan_applications', { p_bank_id: bankId }); }
  reviewLoanApplication(input: { applicationId: string; decision: LoanApplicationDecision; note: string; idempotencyKey: string }): Promise<unknown> {
    return this.#rpc('rim_bank_review_loan_application', {
      p_application_id: input.applicationId, p_decision: input.decision, p_note: input.note, p_idempotency_key: input.idempotencyKey
    });
  }
  listMyLoans(): Promise<unknown> { return this.#rpc('rim_bank_my_loans'); }
  listLoanInstallments(contractId: string): Promise<unknown> { return this.#rpc('rim_bank_loan_installments', { p_contract_id: contractId }); }
  getLoanPayoffQuote(contractId: string): Promise<unknown> { return this.#rpc('rim_bank_loan_payoff_quote', { p_contract_id: contractId }); }
  payoffLoan(input: { contractId: string; idempotencyKey: string }): Promise<unknown> {
    return this.#rpc('rim_bank_payoff_loan', { p_contract_id: input.contractId, p_idempotency_key: input.idempotencyKey });
  }
  repayLoan(input: { contractId: string; amountMinorUnits: bigint; idempotencyKey: string }): Promise<unknown> {
    return this.#rpc('rim_bank_repay_loan', {
      p_contract_id: input.contractId, p_amount_minor_units: input.amountMinorUnits.toString(), p_idempotency_key: input.idempotencyKey
    });
  }
}
