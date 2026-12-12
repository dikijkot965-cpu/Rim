import { createDepositProduct, createLoanProduct } from '../domain/banking.js';

/** Authenticated application boundary for bank directory and product management. */
export class BankingService {
  constructor({ repository, getUser } = {}) {
    if (!repository) throw new TypeError('Banking repository is required.');
    if (typeof getUser !== 'function') throw new TypeError('Banking user resolver is required.');
    this.repository = repository;
    this.getUser = getUser;
  }

  async #run(operation) {
    try {
      const user = await this.getUser();
      if (!user?.id) throw new Error('Authentication is required for banking operations.');
      return { ok: true, value: await operation(user) };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error : new Error(String(error)) };
    }
  }

  createBank(input = {}) {
    return this.#run(() => {
      const name = String(input.name ?? '').trim();
      const shortName = String(input.shortName ?? '').trim();
      const description = String(input.description ?? '').trim();
      if (name.length < 3 || name.length > 80) throw new RangeError('Bank name must contain 3–80 characters.');
      if (shortName.length < 2 || shortName.length > 24) throw new RangeError('Bank short name must contain 2–24 characters.');
      if (description.length > 1000) throw new RangeError('Bank description cannot exceed 1000 characters.');
      return this.repository.createBank({ name, shortName, description });
    });
  }

  listBanks() { return this.#run(() => this.repository.listBanks()); }
  listAdminBanks() { return this.#run(() => this.repository.listAdminBanks()); }
  getMyBanks() { return this.#run(() => this.repository.getMyBanks()); }

  addMember(input = {}) {
    return this.#run(() => {
      const bankId = String(input.bankId ?? '').trim();
      const userId = String(input.userId ?? '').trim();
      const role = String(input.role ?? '');
      if (!bankId || !userId) throw new TypeError('Bank and user identifiers are required.');
      if (!['chair','director','credit_manager','cashier','analyst','auditor'].includes(role)) {
        throw new TypeError('Unsupported bank staff role.');
      }
      return this.repository.addMember({ bankId, userId, role });
    });
  }

  listMembers(bankId) {
    return this.#run(() => {
      const id = String(bankId ?? '').trim();
      if (!id) throw new TypeError('Bank identifier is required.');
      return this.repository.listMembers(id);
    });
  }

  setBankStatus(input = {}) {
    return this.#run(() => {
      const bankId = String(input.bankId ?? '').trim();
      const status = String(input.status ?? '');
      if (!bankId || !['active','paused','resolution','closed'].includes(status)) {
        throw new TypeError('Invalid bank status change.');
      }
      return this.repository.setBankStatus({ bankId, status });
    });
  }

  createDepositProduct(input = {}) {
    return this.#run(() => {
      const name = String(input.name ?? '').trim();
      if (name.length < 3 || name.length > 80) throw new RangeError('Deposit product name must contain 3–80 characters.');
      const product = createDepositProduct({ ...input, id: 'validation-only', bankId: input.bankId });
      return this.repository.createDepositProduct({ ...product, name });
    });
  }

  createLoanProduct(input = {}) {
    return this.#run(() => {
      const name = String(input.name ?? '').trim();
      if (name.length < 3 || name.length > 80) throw new RangeError('Loan product name must contain 3–80 characters.');
      const product = createLoanProduct({ ...input, id: 'validation-only', bankId: input.bankId });
      return this.repository.createLoanProduct({ ...product, name });
    });
  }

  setProductStatus(input = {}) {
    return this.#run(() => {
      const productId = String(input.productId ?? '').trim();
      const productType = String(input.productType ?? '');
      const status = String(input.status ?? '');
      if (!productId || !['deposit','loan'].includes(productType) || !['draft','active','paused','retired'].includes(status)) {
        throw new TypeError('Invalid bank product status change.');
      }
      return this.repository.setProductStatus({ productId, productType, status });
    });
  }

  listDepositProducts(bankId) {
    return this.#run(() => {
      const id = String(bankId ?? '').trim();
      if (!id) throw new TypeError('Bank identifier is required.');
      return this.repository.listDepositProducts(id);
    });
  }

  listLoanProducts(bankId) {
    return this.#run(() => {
      const id = String(bankId ?? '').trim();
      if (!id) throw new TypeError('Bank identifier is required.');
      return this.repository.listLoanProducts(id);
    });
  }

  getAudit(bankId, limit = 50) {
    return this.#run(() => {
      const id = String(bankId ?? '').trim();
      if (!id || !Number.isInteger(limit) || limit < 1 || limit > 100) {
        throw new RangeError('Bank audit requires an identifier and a limit from 1 to 100.');
      }
      return this.repository.getAudit(id, limit);
    });
  }

  openDeposit(input = {}) {
    return this.#run(() => {
      const productId = String(input.productId ?? '').trim();
      const amount = BigInt(input.amountMinorUnits);
      const idempotencyKey = String(input.idempotencyKey ?? '');
      if (!productId || amount <= 0n || amount > 9223372036854775807n
          || !/^[A-Za-z0-9._:-]{8,200}$/.test(idempotencyKey)) {
        throw new TypeError('Deposit requires a product, positive bigint amount and valid idempotency key.');
      }
      return this.repository.openDeposit({ productId, amountMinorUnits: amount, idempotencyKey });
    });
  }

  listMyDeposits() { return this.#run(() => this.repository.listMyDeposits()); }

  closeDeposit(input = {}) {
    return this.#run(() => {
      const contractId = String(input.contractId ?? '').trim();
      const idempotencyKey = String(input.idempotencyKey ?? '');
      if (!contractId || !/^[A-Za-z0-9._:-]{8,200}$/.test(idempotencyKey)) {
        throw new TypeError('Deposit contract and valid idempotency key are required.');
      }
      return this.repository.closeDeposit({ contractId, idempotencyKey });
    });
  }

  applyForLoan(input = {}) {
    return this.#run(() => {
      const productId = String(input.productId ?? '').trim();
      const amount = BigInt(input.amountMinorUnits);
      const firstDueAt = String(input.firstDueAt ?? '');
      const dueDate = new Date(firstDueAt + 'T00:00:00.000Z');
      const idempotencyKey = String(input.idempotencyKey ?? '');
      if (!productId || amount <= 0n || amount > 9223372036854775807n
          || !/^\d{4}-\d{2}-\d{2}$/.test(firstDueAt)
          || !Number.isFinite(dueDate.getTime()) || dueDate.toISOString().slice(0,10) !== firstDueAt
          || dueDate.getTime() < new Date(new Date().toISOString().slice(0,10) + 'T00:00:00.000Z').getTime()
          || !/^[A-Za-z0-9._:-]{8,200}$/.test(idempotencyKey)) {
        throw new TypeError('Loan application requires a product, positive amount, valid due date and idempotency key.');
      }
      return this.repository.applyForLoan({ productId, amountMinorUnits: amount, firstDueAt, idempotencyKey });
    });
  }

  listMyLoanApplications() { return this.#run(() => this.repository.listMyLoanApplications()); }

  listLoanApplications(bankId) {
    return this.#run(() => {
      const id = String(bankId ?? '').trim();
      if (!id) throw new TypeError('Bank identifier is required.');
      return this.repository.listLoanApplications(id);
    });
  }

  reviewLoanApplication(input = {}) {
    return this.#run(() => {
      const applicationId = String(input.applicationId ?? '').trim();
      const decision = String(input.decision ?? '');
      const note = String(input.note ?? '').trim();
      const idempotencyKey = String(input.idempotencyKey ?? '');
      if (!applicationId || !['approve','decline'].includes(decision) || note.length > 1000
          || !/^[A-Za-z0-9._:-]{8,200}$/.test(idempotencyKey)) {
        throw new TypeError('Loan review request is invalid.');
      }
      return this.repository.reviewLoanApplication({ applicationId, decision, note, idempotencyKey });
    });
  }

  listMyLoans() { return this.#run(() => this.repository.listMyLoans()); }

  listLoanInstallments(contractId) {
    return this.#run(() => {
      const id = String(contractId ?? '').trim();
      if (!id) throw new TypeError('Loan contract identifier is required.');
      return this.repository.listLoanInstallments(id);
    });
  }

  getLoanPayoffQuote(contractId) {
    return this.#run(() => {
      const id = String(contractId ?? '').trim();
      if (!id) throw new TypeError('Loan contract identifier is required.');
      return this.repository.getLoanPayoffQuote(id);
    });
  }

  payoffLoan(input = {}) {
    return this.#run(() => {
      const contractId = String(input.contractId ?? '').trim();
      const idempotencyKey = String(input.idempotencyKey ?? '');
      if (!contractId || !/^[A-Za-z0-9._:-]{8,200}$/.test(idempotencyKey)) {
        throw new TypeError('Loan payoff requires a contract and valid idempotency key.');
      }
      return this.repository.payoffLoan({ contractId, idempotencyKey });
    });
  }

  repayLoan(input = {}) {
    return this.#run(() => {
      const contractId = String(input.contractId ?? '').trim();
      const amount = BigInt(input.amountMinorUnits);
      const idempotencyKey = String(input.idempotencyKey ?? '');
      if (!contractId || amount <= 0n || amount > 9223372036854775807n
          || !/^[A-Za-z0-9._:-]{8,200}$/.test(idempotencyKey)) {
        throw new TypeError('Loan repayment requires a contract, positive bigint amount and valid idempotency key.');
      }
      return this.repository.repayLoan({ contractId, amountMinorUnits: amount, idempotencyKey });
    });
  }
}