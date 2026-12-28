import { createDepositProduct, createLoanProduct } from '../domain/banking.js';
import type {
  BankingProductStatus,
  DepositProduct,
  DepositProductInput,
  LoanProduct,
  LoanProductInput
} from '../domain/banking.js';

export type BankStaffRole = 'chair' | 'director' | 'credit_manager' | 'cashier' | 'analyst' | 'auditor';
export type BankStatus = 'active' | 'paused' | 'resolution' | 'closed';
export type BankProductType = 'deposit' | 'loan';
export type BankMinorUnitInput = bigint | number | `${bigint}`;
export type LoanApplicationDecision = 'approve' | 'decline';

export interface AuthenticatedBankUser { readonly id: string; }
export interface CreateBankInput {
  readonly name: string;
  readonly shortName: string;
  readonly description?: string;
}
export interface AddBankMemberInput {
  readonly bankId: string;
  readonly userId: string;
  readonly role: BankStaffRole;
}
export interface SetBankStatusInput { readonly bankId: string; readonly status: BankStatus; }
export type CreateDepositProductCommand = Omit<DepositProductInput, 'id' | 'status'> & { readonly name: string };
export type CreateLoanProductCommand = Omit<LoanProductInput, 'id' | 'status'> & { readonly name: string };
export interface SetBankProductStatusInput {
  readonly productId: string;
  readonly productType: BankProductType;
  readonly status: BankingProductStatus;
}
export interface OpenDepositInput {
  readonly productId: string;
  readonly amountMinorUnits: BankMinorUnitInput;
  readonly idempotencyKey: string;
}
export interface CloseDepositInput { readonly contractId: string; readonly idempotencyKey: string; }
export interface ApplyForLoanInput {
  readonly productId: string;
  readonly amountMinorUnits: BankMinorUnitInput;
  readonly firstDueAt: string;
  readonly idempotencyKey: string;
}
export interface ReviewLoanApplicationInput {
  readonly applicationId: string;
  readonly decision: LoanApplicationDecision;
  readonly note?: string;
  readonly idempotencyKey: string;
}
export interface ContractIdInput { readonly contractId: string; }
export interface RepayLoanInput extends ContractIdInput {
  readonly amountMinorUnits: BankMinorUnitInput;
  readonly idempotencyKey: string;
}
export interface IdempotentContractInput extends ContractIdInput { readonly idempotencyKey: string; }
export interface BankDepositProductRecord extends DepositProduct { readonly name: string; }
export interface BankLoanProductRecord extends LoanProduct { readonly name: string; }

export interface BankingRepositoryPort {
  createBank(input: { name: string; shortName: string; description: string }): unknown | PromiseLike<unknown>;
  listBanks(): unknown | PromiseLike<unknown>;
  listAdminBanks(): unknown | PromiseLike<unknown>;
  getMyBanks(): unknown | PromiseLike<unknown>;
  addMember(input: AddBankMemberInput): unknown | PromiseLike<unknown>;
  listMembers(bankId: string): unknown | PromiseLike<unknown>;
  setBankStatus(input: SetBankStatusInput): unknown | PromiseLike<unknown>;
  createDepositProduct(input: BankDepositProductRecord): unknown | PromiseLike<unknown>;
  createLoanProduct(input: BankLoanProductRecord): unknown | PromiseLike<unknown>;
  setProductStatus(input: SetBankProductStatusInput): unknown | PromiseLike<unknown>;
  listDepositProducts(bankId: string): unknown | PromiseLike<unknown>;
  listLoanProducts(bankId: string): unknown | PromiseLike<unknown>;
  getAudit(bankId: string, limit: number): unknown | PromiseLike<unknown>;
  openDeposit(input: { productId: string; amountMinorUnits: bigint; idempotencyKey: string }): unknown | PromiseLike<unknown>;
  listMyDeposits(): unknown | PromiseLike<unknown>;
  closeDeposit(input: IdempotentContractInput): unknown | PromiseLike<unknown>;
  applyForLoan(input: ApplyForLoanInput & { amountMinorUnits: bigint }): unknown | PromiseLike<unknown>;
  listMyLoanApplications(): unknown | PromiseLike<unknown>;
  listLoanApplications(bankId: string): unknown | PromiseLike<unknown>;
  reviewLoanApplication(input: { applicationId: string; decision: LoanApplicationDecision; note: string; idempotencyKey: string }): unknown | PromiseLike<unknown>;
  listMyLoans(): unknown | PromiseLike<unknown>;
  listLoanInstallments(contractId: string): unknown | PromiseLike<unknown>;
  getLoanPayoffQuote(contractId: string): unknown | PromiseLike<unknown>;
  payoffLoan(input: IdempotentContractInput): unknown | PromiseLike<unknown>;
  repayLoan(input: { contractId: string; amountMinorUnits: bigint; idempotencyKey: string }): unknown | PromiseLike<unknown>;
}
export interface BankingServiceDependencies {
  readonly repository: BankingRepositoryPort;
  readonly getUser: () => AuthenticatedBankUser | null | undefined | PromiseLike<AuthenticatedBankUser | null | undefined>;
}
export type BankingServiceResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: Error };

const MAX_BANK_MINOR_UNITS = 9223372036854775807n;
const BANK_IDEMPOTENCY_KEY = /^[A-Za-z0-9._:-]{8,200}$/;

function positiveBankAmount(value: unknown, label: string): bigint {
  let amount: bigint;
  if (typeof value === 'bigint') {
    amount = value;
  } else if (typeof value === 'number' && Number.isSafeInteger(value)) {
    amount = BigInt(value);
  } else if (typeof value === 'string' && /^(?:0|[1-9]\\d*)$/.test(value)) {
    amount = BigInt(value);
  } else {
    throw new TypeError(`${label} must be an integer minor-unit amount.`);
  }
  if (amount <= 0n || amount > MAX_BANK_MINOR_UNITS) {
    throw new RangeError(`${label} is outside the supported positive bigint range.`);
  }
  return amount;
}

function bankIdempotencyKey(value: unknown): string {
  const key = String(value ?? '');
  if (!BANK_IDEMPOTENCY_KEY.test(key)) throw new TypeError('A valid idempotency key is required.');
  return key;
}

/** Authenticated application boundary for bank directory and product management. */
export class BankingService {
  private readonly repository: BankingRepositoryPort;
  private readonly getUser: BankingServiceDependencies['getUser'];

  constructor({ repository, getUser }: BankingServiceDependencies) {
    if (!repository) throw new TypeError('Banking repository is required.');
    if (typeof getUser !== 'function') throw new TypeError('Banking user resolver is required.');
    this.repository = repository;
    this.getUser = getUser;
  }

  async #run<T>(operation: (user: AuthenticatedBankUser) => T | PromiseLike<T>): Promise<BankingServiceResult<Awaited<T>>> {
    try {
      const user = await this.getUser();
      if (!user?.id) throw new Error('Authentication is required for banking operations.');
      return { ok: true, value: await operation(user) };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error : new Error(String(error)) };
    }
  }

  createBank(input: CreateBankInput): Promise<BankingServiceResult<unknown>> {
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

  listBanks(): Promise<BankingServiceResult<unknown>> { return this.#run(() => this.repository.listBanks()); }
  listAdminBanks(): Promise<BankingServiceResult<unknown>> { return this.#run(() => this.repository.listAdminBanks()); }
  getMyBanks(): Promise<BankingServiceResult<unknown>> { return this.#run(() => this.repository.getMyBanks()); }

  addMember(input: AddBankMemberInput): Promise<BankingServiceResult<unknown>> {
    return this.#run(() => {
      const bankId = String(input.bankId ?? '').trim();
      const userId = String(input.userId ?? '').trim();
      const role = String(input.role ?? '');
      if (!bankId || !userId) throw new TypeError('Bank and user identifiers are required.');
      if (!['chair','director','credit_manager','cashier','analyst','auditor'].includes(role)) {
        throw new TypeError('Unsupported bank staff role.');
      }
      return this.repository.addMember({ bankId, userId, role: role as BankStaffRole });
    });
  }

  listMembers(bankId: string): Promise<BankingServiceResult<unknown>> {
    return this.#run(() => {
      const id = String(bankId ?? '').trim();
      if (!id) throw new TypeError('Bank identifier is required.');
      return this.repository.listMembers(id);
    });
  }

  setBankStatus(input: SetBankStatusInput): Promise<BankingServiceResult<unknown>> {
    return this.#run(() => {
      const bankId = String(input.bankId ?? '').trim();
      const status = String(input.status ?? '');
      if (!bankId || !['active','paused','resolution','closed'].includes(status)) {
        throw new TypeError('Invalid bank status change.');
      }
      return this.repository.setBankStatus({ bankId, status: status as BankStatus });
    });
  }

  createDepositProduct(input: CreateDepositProductCommand): Promise<BankingServiceResult<unknown>> {
    return this.#run(() => {
      const name = String(input.name ?? '').trim();
      if (name.length < 3 || name.length > 80) throw new RangeError('Deposit product name must contain 3–80 characters.');
      const product = createDepositProduct({ ...input, id: 'validation-only', bankId: input.bankId });
      return this.repository.createDepositProduct({ ...product, name });
    });
  }

  createLoanProduct(input: CreateLoanProductCommand): Promise<BankingServiceResult<unknown>> {
    return this.#run(() => {
      const name = String(input.name ?? '').trim();
      if (name.length < 3 || name.length > 80) throw new RangeError('Loan product name must contain 3–80 characters.');
      const product = createLoanProduct({ ...input, id: 'validation-only', bankId: input.bankId });
      return this.repository.createLoanProduct({ ...product, name });
    });
  }

  setProductStatus(input: SetBankProductStatusInput): Promise<BankingServiceResult<unknown>> {
    return this.#run(() => {
      const productId = String(input.productId ?? '').trim();
      const productType = String(input.productType ?? '');
      const status = String(input.status ?? '');
      if (!productId || !['deposit','loan'].includes(productType) || !['draft','active','paused','retired'].includes(status)) {
        throw new TypeError('Invalid bank product status change.');
      }
      return this.repository.setProductStatus({
        productId, productType: productType as BankProductType, status: status as BankingProductStatus
      });
    });
  }

  listDepositProducts(bankId: string): Promise<BankingServiceResult<unknown>> {
    return this.#run(() => {
      const id = String(bankId ?? '').trim();
      if (!id) throw new TypeError('Bank identifier is required.');
      return this.repository.listDepositProducts(id);
    });
  }

  listLoanProducts(bankId: string): Promise<BankingServiceResult<unknown>> {
    return this.#run(() => {
      const id = String(bankId ?? '').trim();
      if (!id) throw new TypeError('Bank identifier is required.');
      return this.repository.listLoanProducts(id);
    });
  }

  getAudit(bankId: string, limit = 50): Promise<BankingServiceResult<unknown>> {
    return this.#run(() => {
      const id = String(bankId ?? '').trim();
      if (!id || !Number.isInteger(limit) || limit < 1 || limit > 100) {
        throw new RangeError('Bank audit requires an identifier and a limit from 1 to 100.');
      }
      return this.repository.getAudit(id, limit);
    });
  }

  openDeposit(input: OpenDepositInput): Promise<BankingServiceResult<unknown>> {
    return this.#run(() => {
      const productId = String(input.productId ?? '').trim();
      if (!productId || productId.length > 200) throw new TypeError('A valid deposit product is required.');
      const amountMinorUnits = positiveBankAmount(input.amountMinorUnits, 'Deposit amount');
      const idempotencyKey = bankIdempotencyKey(input.idempotencyKey);
      return this.repository.openDeposit({ productId, amountMinorUnits, idempotencyKey });
    });
  }

  listMyDeposits(): Promise<BankingServiceResult<unknown>> { return this.#run(() => this.repository.listMyDeposits()); }

  closeDeposit(input: CloseDepositInput): Promise<BankingServiceResult<unknown>> {
    return this.#run(() => {
      const contractId = String(input.contractId ?? '').trim();
      if (!contractId || contractId.length > 200) throw new TypeError('A valid deposit contract is required.');
      return this.repository.closeDeposit({ contractId, idempotencyKey: bankIdempotencyKey(input.idempotencyKey) });
    });
  }

  applyForLoan(input: ApplyForLoanInput): Promise<BankingServiceResult<unknown>> {
    return this.#run(() => {
      const productId = String(input.productId ?? '').trim();
      const amountMinorUnits = positiveBankAmount(input.amountMinorUnits, 'Loan amount');
      const firstDueAt = String(input.firstDueAt ?? '');
      const dueDate = new Date(firstDueAt + 'T00:00:00.000Z');
      const today = new Date(new Date().toISOString().slice(0, 10) + 'T00:00:00.000Z');
      if (!productId || productId.length > 200 || !/^\\d{4}-\\d{2}-\\d{2}$/.test(firstDueAt)
          || !Number.isFinite(dueDate.getTime()) || dueDate.toISOString().slice(0, 10) !== firstDueAt
          || dueDate < today) {
        throw new TypeError('A valid loan product and non-past first due date are required.');
      }
      return this.repository.applyForLoan({
        productId, amountMinorUnits, firstDueAt, idempotencyKey: bankIdempotencyKey(input.idempotencyKey)
      });
    });
  }

  listMyLoanApplications(): Promise<BankingServiceResult<unknown>> {
    return this.#run(() => this.repository.listMyLoanApplications());
  }

  listLoanApplications(bankId: string): Promise<BankingServiceResult<unknown>> {
    return this.#run(() => {
      const id = String(bankId ?? '').trim();
      if (!id || id.length > 200) throw new TypeError('A valid bank identifier is required.');
      return this.repository.listLoanApplications(id);
    });
  }

  reviewLoanApplication(input: ReviewLoanApplicationInput): Promise<BankingServiceResult<unknown>> {
    return this.#run(() => {
      const applicationId = String(input.applicationId ?? '').trim();
      const decision = String(input.decision ?? '');
      const note = String(input.note ?? '').trim();
      if (!applicationId || applicationId.length > 200 || !['approve', 'decline'].includes(decision) || note.length > 1000) {
        throw new TypeError('Loan application review details are invalid.');
      }
      return this.repository.reviewLoanApplication({
        applicationId, decision: decision as LoanApplicationDecision, note,
        idempotencyKey: bankIdempotencyKey(input.idempotencyKey)
      });
    });
  }

  listMyLoans(): Promise<BankingServiceResult<unknown>> { return this.#run(() => this.repository.listMyLoans()); }

  listLoanInstallments(contractId: string): Promise<BankingServiceResult<unknown>> {
    return this.#run(() => {
      const id = String(contractId ?? '').trim();
      if (!id || id.length > 200) throw new TypeError('A valid loan contract identifier is required.');
      return this.repository.listLoanInstallments(id);
    });
  }

  getLoanPayoffQuote(contractId: string): Promise<BankingServiceResult<unknown>> {
    return this.#run(() => {
      const id = String(contractId ?? '').trim();
      if (!id || id.length > 200) throw new TypeError('A valid loan contract identifier is required.');
      return this.repository.getLoanPayoffQuote(id);
    });
  }

  payoffLoan(input: IdempotentContractInput): Promise<BankingServiceResult<unknown>> {
    return this.#run(() => {
      const contractId = String(input.contractId ?? '').trim();
      if (!contractId || contractId.length > 200) throw new TypeError('A valid loan contract identifier is required.');
      return this.repository.payoffLoan({ contractId, idempotencyKey: bankIdempotencyKey(input.idempotencyKey) });
    });
  }

  repayLoan(input: RepayLoanInput): Promise<BankingServiceResult<unknown>> {
    return this.#run(() => {
      const contractId = String(input.contractId ?? '').trim();
      if (!contractId || contractId.length > 200) throw new TypeError('A valid loan contract identifier is required.');
      return this.repository.repayLoan({
        contractId,
        amountMinorUnits: positiveBankAmount(input.amountMinorUnits, 'Repayment amount'),
        idempotencyKey: bankIdempotencyKey(input.idempotencyKey)
      });
    });
  }
}
