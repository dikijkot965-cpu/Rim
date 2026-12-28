class BankingRepository {
  client;
  constructor(client) {
    if (!client || typeof client.rpc !== "function") throw new TypeError("A Supabase RPC client is required.");
    this.client = client;
  }
  async #rpc(name, args = {}) {
    const { data, error } = await this.client.rpc(name, args);
    if (error) throw error;
    return data;
  }
  createBank(input) {
    return this.#rpc("rim_bank_create", { p_name: input.name, p_short_name: input.shortName, p_description: input.description ?? "" });
  }
  listBanks() {
    return this.#rpc("rim_bank_list");
  }
  listAdminBanks() {
    return this.#rpc("rim_bank_admin_list");
  }
  getMyBanks() {
    return this.#rpc("rim_bank_my_banks");
  }
  addMember(input) {
    return this.#rpc("rim_bank_add_member", { p_bank_id: input.bankId, p_user_id: input.userId, p_role: input.role });
  }
  listMembers(bankId) {
    return this.#rpc("rim_bank_list_members", { p_bank_id: bankId });
  }
  setBankStatus(input) {
    return this.#rpc("rim_bank_set_status", { p_bank_id: input.bankId, p_status: input.status });
  }
  createDepositProduct(input) {
    return this.#rpc("rim_bank_create_deposit_product", {
      p_bank_id: input.bankId,
      p_name: input.name,
      p_currency_code: input.currencyCode,
      p_minimum_principal_minor_units: input.minimumPrincipalMinorUnits.toString(),
      p_maximum_principal_minor_units: input.maximumPrincipalMinorUnits.toString(),
      p_annual_rate_basis_points: input.annualRateBasisPoints,
      p_term_days: input.termDays,
      p_day_count_basis: input.dayCountBasis,
      p_compounding: input.compounding,
      p_early_withdrawal_allowed: input.earlyWithdrawalAllowed,
      p_early_withdrawal_penalty_basis_points: input.earlyWithdrawalPenaltyBasisPoints
    });
  }
  createLoanProduct(input) {
    return this.#rpc("rim_bank_create_loan_product", {
      p_bank_id: input.bankId,
      p_name: input.name,
      p_currency_code: input.currencyCode,
      p_minimum_principal_minor_units: input.minimumPrincipalMinorUnits.toString(),
      p_maximum_principal_minor_units: input.maximumPrincipalMinorUnits.toString(),
      p_annual_rate_basis_points: input.annualRateBasisPoints,
      p_term_months: input.termMonths,
      p_repayment_method: input.repaymentMethod,
      p_origination_fee_basis_points: input.originationFeeBasisPoints,
      p_early_repayment_allowed: input.earlyRepaymentAllowed,
      p_late_fee_basis_points: input.lateFeeBasisPoints,
      p_maximum_late_fee_minor_units: input.maximumLateFeeMinorUnits.toString()
    });
  }
  setProductStatus(input) {
    return this.#rpc("rim_bank_set_product_status", {
      p_product_id: input.productId,
      p_product_type: input.productType,
      p_status: input.status
    });
  }
  listDepositProducts(bankId) {
    return this.#rpc("rim_bank_list_deposit_products", { p_bank_id: bankId });
  }
  listLoanProducts(bankId) {
    return this.#rpc("rim_bank_list_loan_products", { p_bank_id: bankId });
  }
  getAudit(bankId, limit = 50) {
    return this.#rpc("rim_bank_audit", { p_bank_id: bankId, p_limit: limit });
  }
  openDeposit(input) {
    return this.#rpc("rim_bank_open_deposit", {
      p_product_id: input.productId,
      p_amount_minor_units: input.amountMinorUnits.toString(),
      p_idempotency_key: input.idempotencyKey
    });
  }
  listMyDeposits() {
    return this.#rpc("rim_bank_my_deposits");
  }
  closeDeposit(input) {
    return this.#rpc("rim_bank_close_deposit", { p_contract_id: input.contractId, p_idempotency_key: input.idempotencyKey });
  }
  applyForLoan(input) {
    return this.#rpc("rim_bank_apply_for_loan", {
      p_product_id: input.productId,
      p_amount_minor_units: input.amountMinorUnits.toString(),
      p_first_due_at: input.firstDueAt,
      p_idempotency_key: input.idempotencyKey
    });
  }
  listMyLoanApplications() {
    return this.#rpc("rim_bank_my_loan_applications");
  }
  listLoanApplications(bankId) {
    return this.#rpc("rim_bank_list_loan_applications", { p_bank_id: bankId });
  }
  reviewLoanApplication(input) {
    return this.#rpc("rim_bank_review_loan_application", {
      p_application_id: input.applicationId,
      p_decision: input.decision,
      p_note: input.note,
      p_idempotency_key: input.idempotencyKey
    });
  }
  listMyLoans() {
    return this.#rpc("rim_bank_my_loans");
  }
  listLoanInstallments(contractId) {
    return this.#rpc("rim_bank_loan_installments", { p_contract_id: contractId });
  }
  getLoanPayoffQuote(contractId) {
    return this.#rpc("rim_bank_loan_payoff_quote", { p_contract_id: contractId });
  }
  payoffLoan(input) {
    return this.#rpc("rim_bank_payoff_loan", { p_contract_id: input.contractId, p_idempotency_key: input.idempotencyKey });
  }
  repayLoan(input) {
    return this.#rpc("rim_bank_repay_loan", {
      p_contract_id: input.contractId,
      p_amount_minor_units: input.amountMinorUnits.toString(),
      p_idempotency_key: input.idempotencyKey
    });
  }
}
export {
  BankingRepository
};
