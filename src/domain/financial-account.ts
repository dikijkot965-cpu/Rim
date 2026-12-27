import { normalizeCurrencyCode, toMinorUnits } from './money.js';

type MinorUnitInput = bigint | number | string;
type TimestampInput = Date | number | string;

export type FinancialAccountOwnerType =
  | 'user' | 'organization' | 'channel' | 'bank' | 'central_bank'
  | 'treasury' | 'platform' | 'issuer' | 'clearing';
export type FinancialAccountType = 'asset' | 'liability' | 'equity' | 'income' | 'expense';
export type FinancialAccountStatus = 'active' | 'frozen' | 'closed';
export type FinancialHoldStatus = 'active' | 'released' | 'captured' | 'expired';
export type FinancialHoldAction = 'release' | 'capture' | 'expire';
export type NormalSide = 'debit' | 'credit';

export interface FinancialAccountInput {
  id: string;
  ownerType: FinancialAccountOwnerType;
  ownerId: string;
  currencyCode: string;
  accountType: FinancialAccountType;
  status?: FinancialAccountStatus;
  allowOverdraft?: boolean;
  overdraftLimitMinorUnits?: MinorUnitInput;
}

export interface FinancialAccount {
  readonly id: string;
  readonly ownerType: FinancialAccountOwnerType;
  readonly ownerId: string;
  readonly currencyCode: string;
  readonly accountType: FinancialAccountType;
  readonly normalSide: NormalSide;
  readonly status: FinancialAccountStatus;
  readonly allowOverdraft: boolean;
  readonly overdraftLimitMinorUnits: bigint;
}

export interface AccountJournalEntryInput {
  accountId: string;
  currencyCode: string;
  side: NormalSide;
  amountMinorUnits: MinorUnitInput;
}

export interface FinancialHoldRecord {
  id: string;
  accountId: string;
  currencyCode: string;
  amountMinorUnits: MinorUnitInput;
  status: FinancialHoldStatus;
  createdAt?: TimestampInput;
  updatedAt?: TimestampInput;
  expiresAt: TimestampInput;
  releasedAt?: TimestampInput;
  capturedAt?: TimestampInput;
  expiredAt?: TimestampInput;
}

export interface CreateFinancialHoldInput {
  id: string;
  accountId: string;
  currencyCode: string;
  amountMinorUnits: MinorUnitInput;
  createdAt?: TimestampInput;
  expiresAt: TimestampInput;
}

export interface FinancialHold {
  readonly id: string;
  readonly accountId: string;
  readonly currencyCode: string;
  readonly amountMinorUnits: bigint;
  readonly status: 'active';
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly expiresAt: string;
}

export interface TransitionedFinancialHold extends Omit<FinancialHoldRecord, 'status'> {
  readonly status: Exclude<FinancialHoldStatus, 'active'>;
  readonly updatedAt: string;
  readonly releasedAt?: TimestampInput;
  readonly capturedAt?: TimestampInput;
  readonly expiredAt?: TimestampInput;
}

export interface AccountBalanceSnapshot {
  readonly balanceMinorUnits: bigint;
  readonly reservedMinorUnits: bigint;
  readonly availableMinorUnits: bigint;
}

export interface SpendCheckResult extends AccountBalanceSnapshot {
  readonly spendMinorUnits: bigint;
  readonly remainingAvailableMinorUnits: bigint;
}

const OWNER_TYPES: ReadonlySet<FinancialAccountOwnerType> = new Set([
  'user', 'organization', 'channel', 'bank', 'central_bank',
  'treasury', 'platform', 'issuer', 'clearing'
]);
const ACCOUNT_TYPES: ReadonlySet<FinancialAccountType> = new Set([
  'asset', 'liability', 'equity', 'income', 'expense'
]);
const ACCOUNT_STATUSES: ReadonlySet<FinancialAccountStatus> = new Set([
  'active', 'frozen', 'closed'
]);
const HOLD_STATUSES: ReadonlySet<FinancialHoldStatus> = new Set([
  'active', 'released', 'captured', 'expired'
]);
const NORMAL_SIDE: Readonly<Record<FinancialAccountType, NormalSide>> = Object.freeze({
  asset: 'debit',
  expense: 'debit',
  liability: 'credit',
  equity: 'credit',
  income: 'credit'
});

function requiredText(value: unknown, label: string, maxLength = 128): string {
  const text = String(value ?? '').trim();
  if (!text || text.length > maxLength) {
    throw new TypeError(`${label} must contain 1–${maxLength} characters.`);
  }
  return text;
}

function timestamp(value: unknown, label: string): number {
  const result = value instanceof Date
    ? value.getTime()
    : typeof value === 'number'
      ? value
      : Date.parse(String(value ?? ''));
  if (!Number.isFinite(result)) throw new TypeError(`${label} must be a valid timestamp.`);
  return result;
}

function normalizeAccount(account: FinancialAccountInput | FinancialAccount): FinancialAccount {
  if (!account || typeof account !== 'object') throw new TypeError('Financial account is required.');
  return createFinancialAccount(account);
}

export function createFinancialAccount({
  id,
  ownerType,
  ownerId,
  currencyCode,
  accountType,
  status = 'active',
  allowOverdraft = false,
  overdraftLimitMinorUnits = 0n
}: FinancialAccountInput): FinancialAccount {
  const accountOwnerType = requiredText(ownerType, 'Owner type') as FinancialAccountOwnerType;
  const type = requiredText(accountType, 'Account type') as FinancialAccountType;
  const accountStatus = requiredText(status, 'Account status') as FinancialAccountStatus;
  if (!OWNER_TYPES.has(accountOwnerType)) throw new TypeError('Unsupported financial account owner type.');
  if (!ACCOUNT_TYPES.has(type)) throw new TypeError('Unsupported financial account type.');
  if (!ACCOUNT_STATUSES.has(accountStatus)) throw new TypeError('Unsupported financial account status.');
  if (typeof allowOverdraft !== 'boolean') throw new TypeError('allowOverdraft must be a boolean.');
  const overdraftLimit = toMinorUnits(overdraftLimitMinorUnits);
  if (overdraftLimit < 0n) throw new RangeError('Overdraft limit cannot be negative.');
  if (allowOverdraft && overdraftLimit <= 0n) {
    throw new RangeError('An overdraft-enabled account requires a positive explicit limit.');
  }
  if (!allowOverdraft && overdraftLimit !== 0n) {
    throw new TypeError('An overdraft limit requires allowOverdraft=true.');
  }
  return Object.freeze({
    id: requiredText(id, 'Account ID'),
    ownerType: accountOwnerType,
    ownerId: requiredText(ownerId, 'Owner ID'),
    currencyCode: normalizeCurrencyCode(currencyCode),
    accountType: type,
    normalSide: NORMAL_SIDE[type],
    status: accountStatus,
    allowOverdraft,
    overdraftLimitMinorUnits: overdraftLimit
  });
}

/** Calculate the signed balance using the account type's normal side. */
export function calculateAccountBalance(
  account: FinancialAccountInput | FinancialAccount,
  entries: readonly AccountJournalEntryInput[]
): bigint {
  const normalized = normalizeAccount(account);
  if (!Array.isArray(entries)) throw new TypeError('Journal entries must be an array.');
  let debits = 0n;
  let credits = 0n;
  for (const entry of entries) {
    if (entry?.accountId !== normalized.id) continue;
    if (entry.currencyCode !== normalized.currencyCode) {
      throw new TypeError('Journal entry currency does not match the account currency.');
    }
    if (entry.side !== 'debit' && entry.side !== 'credit') {
      throw new TypeError('Journal entry side must be debit or credit.');
    }
    const amount = toMinorUnits(entry.amountMinorUnits);
    if (amount <= 0n) throw new RangeError('Journal entry amount must be positive.');
    if (entry.side === 'debit') debits += amount;
    else credits += amount;
  }
  return normalized.normalSide === 'debit' ? debits - credits : credits - debits;
}

/** Calculate posted, reserved and spendable amounts at a deterministic instant. */
export function calculateAvailableBalance(
  account: FinancialAccountInput | FinancialAccount,
  entries: readonly AccountJournalEntryInput[],
  holds: readonly FinancialHoldRecord[] = [],
  now: TimestampInput = Date.now()
): AccountBalanceSnapshot {
  const normalized = normalizeAccount(account);
  if (!Array.isArray(holds)) throw new TypeError('Financial holds must be an array.');
  const instant = timestamp(now, 'Current time');
  const balanceMinorUnits = calculateAccountBalance(normalized, entries);
  let reservedMinorUnits = 0n;
  for (const hold of holds) {
    if (hold?.accountId !== normalized.id || hold.status !== 'active') continue;
    if (hold.currencyCode !== normalized.currencyCode) {
      throw new TypeError('Financial hold currency does not match the account currency.');
    }
    const amount = toMinorUnits(hold.amountMinorUnits);
    if (amount <= 0n) throw new RangeError('Financial hold amount must be positive.');
    if (timestamp(hold.expiresAt, 'Hold expiry') > instant) reservedMinorUnits += amount;
  }
  return Object.freeze({
    balanceMinorUnits,
    reservedMinorUnits,
    availableMinorUnits: balanceMinorUnits - reservedMinorUnits
  });
}

/** Validate a debit against current available funds before the database posts it. */
export function assertCanSpend(
  account: FinancialAccountInput | FinancialAccount,
  entries: readonly AccountJournalEntryInput[],
  holds: readonly FinancialHoldRecord[],
  amountMinorUnits: MinorUnitInput,
  now: TimestampInput = Date.now()
): SpendCheckResult {
  const normalized = normalizeAccount(account);
  if (normalized.status !== 'active') throw new Error('Financial account is not active.');
  const amount = toMinorUnits(amountMinorUnits);
  if (amount <= 0n) throw new RangeError('Spend amount must be positive.');
  const snapshot = calculateAvailableBalance(normalized, entries, holds, now);
  const remainingAvailableMinorUnits = snapshot.availableMinorUnits - amount;
  const minimumAllowed = normalized.allowOverdraft ? -normalized.overdraftLimitMinorUnits : 0n;
  if (remainingAvailableMinorUnits < minimumAllowed) {
    throw new RangeError('Insufficient available balance or overdraft limit exceeded.');
  }
  return Object.freeze({
    ...snapshot,
    spendMinorUnits: amount,
    remainingAvailableMinorUnits
  });
}

export function createFinancialHold({
  id,
  accountId,
  currencyCode,
  amountMinorUnits,
  createdAt = new Date().toISOString(),
  expiresAt
}: CreateFinancialHoldInput): FinancialHold {
  const holdId = requiredText(id, 'Hold ID');
  const account = requiredText(accountId, 'Account ID');
  const currency = normalizeCurrencyCode(currencyCode);
  const amount = toMinorUnits(amountMinorUnits);
  if (amount <= 0n) throw new RangeError('Hold amount must be positive.');
  const createdTime = timestamp(createdAt, 'Hold creation time');
  const expiresTime = timestamp(expiresAt, 'Hold expiry');
  if (expiresTime <= createdTime) throw new RangeError('Hold expiry must be after creation.');
  const createdIso = new Date(createdTime).toISOString();
  return Object.freeze({
    id: holdId,
    accountId: account,
    currencyCode: currency,
    amountMinorUnits: amount,
    status: 'active',
    createdAt: createdIso,
    updatedAt: createdIso,
    expiresAt: new Date(expiresTime).toISOString()
  });
}

/** Apply a legal one-way state transition to an active hold. */
export function transitionFinancialHold(
  hold: FinancialHoldRecord | FinancialHold,
  action: FinancialHoldAction,
  now: TimestampInput = new Date().toISOString()
): TransitionedFinancialHold {
  if (!hold || typeof hold !== 'object') throw new TypeError('Financial hold is required.');
  if (!HOLD_STATUSES.has(hold.status)) throw new TypeError('Unknown financial hold status.');
  if (hold.status !== 'active') throw new Error('Only active holds can transition.');
  const instant = timestamp(now, 'Transition time');
  const expiry = timestamp(hold.expiresAt, 'Hold expiry');
  if (!['release', 'capture', 'expire'].includes(action)) throw new TypeError('Unsupported financial hold action.');
  if (action === 'expire' && instant < expiry) throw new Error('A hold cannot expire before its expiry time.');
  if (action === 'capture' && instant >= expiry) throw new Error('An expired hold cannot be captured.');
  const status: Exclude<FinancialHoldStatus, 'active'> =
    action === 'release' ? 'released' : action === 'capture' ? 'captured' : 'expired';
  const at = new Date(instant).toISOString();
  return Object.freeze({
    ...hold,
    status,
    updatedAt: at,
    ...(action === 'release' ? { releasedAt: at } : {}),
    ...(action === 'capture' ? { capturedAt: at } : {}),
    ...(action === 'expire' ? { expiredAt: at } : {})
  });
}
