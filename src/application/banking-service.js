import { createDepositProduct, createLoanProduct } from "../domain/banking.js";
const MAX_BANK_MINOR_UNITS = 9223372036854775807n;
const BANK_IDEMPOTENCY_KEY = /^[A-Za-z0-9._:-]{8,200}$/;
function positiveBankAmount(value, label) {
  let amount;
  if (typeof value === "bigint") {
    amount = value;
  } else if (typeof value === "number" && Number.isSafeInteger(value)) {
    amount = BigInt(value);
  } else if (typeof value === "string" && /^(?:0|[1-9]\\d*)$/.test(value)) {
    amount = BigInt(value);
  } else {
    throw new TypeError(`${label} must be an integer minor-unit amount.`);
  }
  if (amount <= 0n || amount > MAX_BANK_MINOR_UNITS) {
    throw new RangeError(`${label} is outside the supported positive bigint range.`);
  }
  return amount;
}
function bankIdempotencyKey(value) {
  const key = String(value ?? "");
  if (!BANK_IDEMPOTENCY_KEY.test(key)) throw new TypeError("A valid idempotency key is required.");
  return key;
}
class BankingService {
  repository;
  getUser;
  constructor({ repository, getUser }) {
    if (!repository) throw new TypeError("Banking repository is required.");
    if (typeof getUser !== "function") throw new TypeError("Banking user resolver is required.");
    this.repository = repository;
    this.getUser = getUser;
  }
  async #run(operation) {
    try {
      const user = await this.getUser();
      if (!user?.id) throw new Error("Authentication is required for banking operations.");
      return { ok: true, value: await operation(user) };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error : new Error(String(error)) };
    }
  }
  createBank(input) {
    return this.#run(() => {
      const name = String(input.name ?? "").trim();
      const shortName = String(input.shortName ?? "").trim();
      const description = String(input.description ?? "").trim();
      if (name.length < 3 || name.length > 80) throw new RangeError("Bank name must contain 3\u201380 characters.");
      if (shortName.length < 2 || shortName.length > 24) throw new RangeError("Bank short name must contain 2\u201324 characters.");
      if (description.length > 1e3) throw new RangeError("Bank description cannot exceed 1000 characters.");
      return this.repository.createBank({ name, shortName, description });
    });
  }
  listBanks() {
    return this.#run(() => this.repository.listBanks());
  }
  listAdminBanks() {
    return this.#run(() => this.repository.listAdminBanks());
  }
  getMyBanks() {
    return this.#run(() => this.repository.getMyBanks());
  }
  addMember(input) {
    return this.#run(() => {
      const bankId = String(input.bankId ?? "").trim();
      const userId = String(input.userId ?? "").trim();
      const role = String(input.role ?? "");
      if (!bankId || !userId) throw new TypeError("Bank and user identifiers are required.");
      if (!["chair", "director", "credit_manager", "cashier", "analyst", "auditor"].includes(role)) {
        throw new TypeError("Unsupported bank staff role.");
      }
      return this.repository.addMember({ bankId, userId, role });
    });
  }
  listMembers(bankId) {
    return this.#run(() => {
      const id = String(bankId ?? "").trim();
      if (!id) throw new TypeError("Bank identifier is required.");
      return this.repository.listMembers(id);
    });
  }
  setBankStatus(input) {
    return this.#run(() => {
      const bankId = String(input.bankId ?? "").trim();
      const status = String(input.status ?? "");
      if (!bankId || !["active", "paused", "resolution", "closed"].includes(status)) {
        throw new TypeError("Invalid bank status change.");
      }
      return this.repository.setBankStatus({ bankId, status });
    });
  }
  createDepositProduct(input) {
    return this.#run(() => {
      const name = String(input.name ?? "").trim();
      if (name.length < 3 || name.length > 80) throw new RangeError("Deposit product name must contain 3\u201380 characters.");
      const product = createDepositProduct({ ...input, id: "validation-only", bankId: input.bankId });
      return this.repository.createDepositProduct({ ...product, name });
    });
  }
  createLoanProduct(input) {
    return this.#run(() => {
      const name = String(input.name ?? "").trim();
      if (name.length < 3 || name.length > 80) throw new RangeError("Loan product name must contain 3\u201380 characters.");
      const product = createLoanProduct({ ...input, id: "validation-only", bankId: input.bankId });
      return this.repository.createLoanProduct({ ...product, name });
    });
  }
  setProductStatus(input) {
    return this.#run(() => {
      const productId = String(input.productId ?? "").trim();
      const productType = String(input.productType ?? "");
      const status = String(input.status ?? "");
      if (!productId || !["deposit", "loan"].includes(productType) || !["draft", "active", "paused", "retired"].includes(status)) {
        throw new TypeError("Invalid bank product status change.");
      }
      return this.repository.setProductStatus({
        productId,
        productType,
        status
      });
    });
  }
  listDepositProducts(bankId) {
    return this.#run(() => {
      const id = String(bankId ?? "").trim();
      if (!id) throw new TypeError("Bank identifier is required.");
      return this.repository.listDepositProducts(id);
    });
  }
  listLoanProducts(bankId) {
    return this.#run(() => {
      const id = String(bankId ?? "").trim();
      if (!id) throw new TypeError("Bank identifier is required.");
      return this.repository.listLoanProducts(id);
    });
  }
  getAudit(bankId, limit = 50) {
    return this.#run(() => {
      const id = String(bankId ?? "").trim();
      if (!id || !Number.isInteger(limit) || limit < 1 || limit > 100) {
        throw new RangeError("Bank audit requires an identifier and a limit from 1 to 100.");
      }
      return this.repository.getAudit(id, limit);
    });
  }
  openDeposit(input) {
    return this.#run(() => {
      const productId = String(input.productId ?? "").trim();
      if (!productId || productId.length > 200) throw new TypeError("A valid deposit product is required.");
      const amountMinorUnits = positiveBankAmount(input.amountMinorUnits, "Deposit amount");
      const idempotencyKey = bankIdempotencyKey(input.idempotencyKey);
      return this.repository.openDeposit({ productId, amountMinorUnits, idempotencyKey });
    });
  }
  listMyDeposits() {
    return this.#run(() => this.repository.listMyDeposits());
  }
  closeDeposit(input) {
    return this.#run(() => {
      const contractId = String(input.contractId ?? "").trim();
      if (!contractId || contractId.length > 200) throw new TypeError("A valid deposit contract is required.");
      return this.repository.closeDeposit({ contractId, idempotencyKey: bankIdempotencyKey(input.idempotencyKey) });
    });
  }
  applyForLoan(input) {
    return this.#run(() => {
      const productId = String(input.productId ?? "").trim();
      const amountMinorUnits = positiveBankAmount(input.amountMinorUnits, "Loan amount");
      const firstDueAt = String(input.firstDueAt ?? "");
      const dueDate = /* @__PURE__ */ new Date(firstDueAt + "T00:00:00.000Z");
      const today = /* @__PURE__ */ new Date((/* @__PURE__ */ new Date()).toISOString().slice(0, 10) + "T00:00:00.000Z");
      if (!productId || productId.length > 200 || !/^\\d{4}-\\d{2}-\\d{2}$/.test(firstDueAt) || !Number.isFinite(dueDate.getTime()) || dueDate.toISOString().slice(0, 10) !== firstDueAt || dueDate < today) {
        throw new TypeError("A valid loan product and non-past first due date are required.");
      }
      return this.repository.applyForLoan({
        productId,
        amountMinorUnits,
        firstDueAt,
        idempotencyKey: bankIdempotencyKey(input.idempotencyKey)
      });
    });
  }
  listMyLoanApplications() {
    return this.#run(() => this.repository.listMyLoanApplications());
  }
  listLoanApplications(bankId) {
    return this.#run(() => {
      const id = String(bankId ?? "").trim();
      if (!id || id.length > 200) throw new TypeError("A valid bank identifier is required.");
      return this.repository.listLoanApplications(id);
    });
  }
  reviewLoanApplication(input) {
    return this.#run(() => {
      const applicationId = String(input.applicationId ?? "").trim();
      const decision = String(input.decision ?? "");
      const note = String(input.note ?? "").trim();
      if (!applicationId || applicationId.length > 200 || !["approve", "decline"].includes(decision) || note.length > 1e3) {
        throw new TypeError("Loan application review details are invalid.");
      }
      return this.repository.reviewLoanApplication({
        applicationId,
        decision,
        note,
        idempotencyKey: bankIdempotencyKey(input.idempotencyKey)
      });
    });
  }
  listMyLoans() {
    return this.#run(() => this.repository.listMyLoans());
  }
  listLoanInstallments(contractId) {
    return this.#run(() => {
      const id = String(contractId ?? "").trim();
      if (!id || id.length > 200) throw new TypeError("A valid loan contract identifier is required.");
      return this.repository.listLoanInstallments(id);
    });
  }
  getLoanPayoffQuote(contractId) {
    return this.#run(() => {
      const id = String(contractId ?? "").trim();
      if (!id || id.length > 200) throw new TypeError("A valid loan contract identifier is required.");
      return this.repository.getLoanPayoffQuote(id);
    });
  }
  payoffLoan(input) {
    return this.#run(() => {
      const contractId = String(input.contractId ?? "").trim();
      if (!contractId || contractId.length > 200) throw new TypeError("A valid loan contract identifier is required.");
      return this.repository.payoffLoan({ contractId, idempotencyKey: bankIdempotencyKey(input.idempotencyKey) });
    });
  }
  repayLoan(input) {
    return this.#run(() => {
      const contractId = String(input.contractId ?? "").trim();
      if (!contractId || contractId.length > 200) throw new TypeError("A valid loan contract identifier is required.");
      return this.repository.repayLoan({
        contractId,
        amountMinorUnits: positiveBankAmount(input.amountMinorUnits, "Repayment amount"),
        idempotencyKey: bankIdempotencyKey(input.idempotencyKey)
      });
    });
  }
}
export {
  BankingService
};
