import { normalizeCurrencyCode } from '../domain/money.js';

const KEY_PATTERN = /^[A-Za-z0-9._:-]{8,200}$/;
const MAX_RATE_BPS = 100_000;

export interface RecordPolicyDecisionInput {
  readonly currencyCode: string;
  readonly policyRateBasisPoints: number;
  readonly reserveRatioBasisPoints: number;
  readonly depositFacilityRateBasisPoints: number;
  readonly lendingFacilityRateBasisPoints: number;
  readonly effectiveAt: string;
  readonly reason: string;
  readonly idempotencyKey: string;
}

export interface SetRcbOfficialInput {
  readonly userId: string;
  readonly role: 'chair' | 'policy_member' | 'supervisor';
  readonly active: boolean;
  readonly reason: string;
}

export interface CentralBankPolicyRepositoryPort {
  recordPolicyDecision(input: RecordPolicyDecisionInput): unknown | PromiseLike<unknown>;
  setOfficial(input: SetRcbOfficialInput): unknown | PromiseLike<unknown>;
  canManageOfficials(): unknown | PromiseLike<unknown>;
  canRecordPolicy(): unknown | PromiseLike<unknown>;
  listPolicyHistory(currencyCode: string, limit: number): unknown | PromiseLike<unknown>;
}

export interface AuthenticatedPolicyUser {
  readonly id: string;
}

export interface CentralBankPolicyServiceDependencies {
  readonly repository: CentralBankPolicyRepositoryPort;
  readonly getUser: () => AuthenticatedPolicyUser | null | undefined | PromiseLike<AuthenticatedPolicyUser | null | undefined>;
}

export type PolicyOperationResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: Error };

function rate(value: unknown, label: string, maximum = MAX_RATE_BPS): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0 || value > maximum) {
    throw new RangeError(`${label} must be an integer from 0 to ${maximum} basis points.`);
  }
  return value;
}

function reasonText(value: unknown): string {
  const result = String(value ?? '').trim();
  if (result.length < 3 || result.length > 1000) {
    throw new RangeError('Policy decision reason must contain 3–1000 characters.');
  }
  return result;
}

function timestamp(value: unknown): string {
  const input = String(value ?? '');
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/.test(input)) {
    throw new TypeError('Policy effective time must be an ISO-8601 timestamp with timezone.');
  }
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})/.exec(input);
  if (!match) throw new TypeError('Policy effective time must be a valid calendar timestamp.');
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6]);
  const calendar = new Date(Date.UTC(year, month - 1, day, hour, minute, second));
  if (calendar.getUTCFullYear() !== year || calendar.getUTCMonth() !== month - 1
      || calendar.getUTCDate() !== day || calendar.getUTCHours() !== hour
      || calendar.getUTCMinutes() !== minute || calendar.getUTCSeconds() !== second) {
    throw new TypeError('Policy effective time must be a valid calendar timestamp.');
  }
  const parsed = new Date(input);
  if (!Number.isFinite(parsed.getTime()) || parsed.getTime() < Date.now()) {
    throw new RangeError('Policy effective time must be a valid present or future timestamp.');
  }
  return parsed.toISOString();
}

/** Application boundary. PostgreSQL remains the authority for RCB appointments. */
export class CentralBankPolicyService {
  private readonly repository: CentralBankPolicyRepositoryPort;
  private readonly getUser: CentralBankPolicyServiceDependencies['getUser'];

  constructor({ repository, getUser }: CentralBankPolicyServiceDependencies) {
    if (!repository) throw new TypeError('Central-bank policy repository is required.');
    if (typeof getUser !== 'function') throw new TypeError('Authenticated user resolver is required.');
    this.repository = repository;
    this.getUser = getUser;
  }

  async #run<T>(operation: (user: AuthenticatedPolicyUser) => T | PromiseLike<T>): Promise<PolicyOperationResult<Awaited<T>>> {
    try {
      const user = await this.getUser();
      if (!user?.id) throw new Error('Authentication is required for central-bank policy operations.');
      return { ok: true, value: await operation(user) };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error : new Error(String(error)) };
    }
  }

  recordDecision(input: RecordPolicyDecisionInput): Promise<PolicyOperationResult<unknown>> {
    return this.#run(() => {
      const currencyCode = normalizeCurrencyCode(input.currencyCode);
      const policyRateBasisPoints = rate(input.policyRateBasisPoints, 'Policy rate');
      const reserveRatioBasisPoints = rate(input.reserveRatioBasisPoints, 'Reserve ratio', 10_000);
      const depositFacilityRateBasisPoints = rate(input.depositFacilityRateBasisPoints, 'Deposit facility rate');
      const lendingFacilityRateBasisPoints = rate(input.lendingFacilityRateBasisPoints, 'Lending facility rate');
      if (depositFacilityRateBasisPoints > policyRateBasisPoints
          || lendingFacilityRateBasisPoints < policyRateBasisPoints) {
        throw new RangeError('Facility rates must bracket the policy rate.');
      }
      const effectiveAt = timestamp(input.effectiveAt);
      const reason = reasonText(input.reason);
      const idempotencyKey = String(input.idempotencyKey ?? '');
      if (!KEY_PATTERN.test(idempotencyKey)) throw new TypeError('A valid idempotency key is required.');
      return this.repository.recordPolicyDecision({
        currencyCode, policyRateBasisPoints, reserveRatioBasisPoints,
        depositFacilityRateBasisPoints, lendingFacilityRateBasisPoints,
        effectiveAt, reason, idempotencyKey
      });
    });
  }

  setOfficial(input: SetRcbOfficialInput): Promise<PolicyOperationResult<unknown>> {
    return this.#run(() => {
      const target = String(input.userId ?? '').trim();
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(target)) {
        throw new TypeError('A valid target user UUID is required.');
      }
      if (!['chair', 'policy_member', 'supervisor'].includes(input.role)) {
        throw new TypeError('Unsupported RCB appointment role.');
      }
      if (typeof input.active !== 'boolean') throw new TypeError('Appointment active state must be explicit.');
      return this.repository.setOfficial({ userId: target, role: input.role, active: input.active, reason: reasonText(input.reason) });
    });
  }

  canManageOfficials(): Promise<PolicyOperationResult<unknown>> {
    return this.#run(() => this.repository.canManageOfficials());
  }

  canRecordPolicy(): Promise<PolicyOperationResult<unknown>> {
    return this.#run(() => this.repository.canRecordPolicy());
  }

  listHistory(currencyCode: string, limit = 50): Promise<PolicyOperationResult<unknown>> {
    return this.#run(() => {
      const currency = normalizeCurrencyCode(currencyCode);
      if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
        throw new RangeError('Policy history limit must be between 1 and 100.');
      }
      return this.repository.listPolicyHistory(currency, limit);
    });
  }
}
