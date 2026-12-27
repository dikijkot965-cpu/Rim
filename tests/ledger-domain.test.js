import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createJournal,
  createTransferJournal,
  serializeJournal
} from '../src/domain/ledger.js';

function transfer(overrides = {}) {
  return {
    transactionId: 'tx-001',
    idempotencyKey: 'idem-001',
    fromAccountId: 'account-sender',
    toAccountId: 'account-recipient',
    currencyCode: 'LUNA',
    amountMinorUnits: 1000n,
    ...overrides
  };
}

test('journals balance independently per currency and freeze normalized entries', () => {
  const journal = createJournal({
    transactionId: 'tx-multi',
    idempotencyKey: 'idem-multi',
    reference: '  invoice-42  ',
    description: '  settlement  ',
    entries: [
      { accountId: 'cash', currencyCode: 'LUNA', side: 'debit', amountMinorUnits: 100n },
      { accountId: 'revenue', currencyCode: 'LUNA', side: 'credit', amountMinorUnits: 100n },
      { accountId: 'cash-eur', currencyCode: 'EUR', side: 'debit', amountMinorUnits: 250n },
      { accountId: 'revenue-eur', currencyCode: 'EUR', side: 'credit', amountMinorUnits: 250n }
    ]
  });
  assert.equal(journal.reference, 'invoice-42');
  assert.equal(journal.description, 'settlement');
  assert.equal(journal.entries.length, 4);
  assert.equal(journal.entries[0].currencyCode, 'LUNA');
  assert.equal(journal.entries[0].amountMinorUnits, 100n);
  assert.equal(Object.isFrozen(journal), true);
  assert.equal(Object.isFrozen(journal.entries), true);
  assert.equal(Object.isFrozen(journal.entries[0]), true);
});

test('journals reject unbalanced or one-sided currency totals', () => {
  const base = {
    transactionId: 'tx-bad',
    idempotencyKey: 'idem-bad'
  };
  assert.throws(() => createJournal({
    ...base,
    entries: [
      { accountId: 'cash', currencyCode: 'LUNA', side: 'debit', amountMinorUnits: 100n },
      { accountId: 'revenue', currencyCode: 'LUNA', side: 'credit', amountMinorUnits: 99n }
    ]
  }), /not balanced for LUNA/i);
  assert.throws(() => createJournal({
    ...base,
    entries: [
      { accountId: 'cash', currencyCode: 'LUNA', side: 'debit', amountMinorUnits: 100n },
      { accountId: 'revenue', currencyCode: 'EUR', side: 'credit', amountMinorUnits: 100n }
    ]
  }), /not balanced for LUNA|not balanced for EUR/i);
  assert.throws(() => createJournal({ ...base, entries: [] }), /at least two entries/i);
});

test('journal entries reject invalid side, zero amounts and missing account identity', () => {
  const base = { transactionId: 'tx-invalid', idempotencyKey: 'idem-invalid' };
  const entry = { accountId: 'cash', currencyCode: 'LUNA', side: 'debit', amountMinorUnits: 1n };
  assert.throws(() => createJournal({ ...base, entries: [entry, { ...entry, accountId: 'other', side: 'hold' }] }), /side must be debit or credit/i);
  assert.throws(() => createJournal({ ...base, entries: [entry, { ...entry, accountId: 'other', side: 'credit', amountMinorUnits: 0n }] }), /amount must be positive/i);
  assert.throws(() => createJournal({ ...base, entries: [entry, { ...entry, accountId: '', side: 'credit' }] }), /account ID/i);
});

test('transfer journals debit sender by amount plus fee and credit recipient plus fee revenue', () => {
  const journal = createTransferJournal(transfer({
    feeMinorUnits: 25n,
    feeAccountId: 'account-fees',
    reference: 'transfer-ref'
  }));
  assert.equal(journal.entries.length, 3);
  assert.deepEqual(journal.entries.map(entry => [entry.accountId, entry.side, entry.amountMinorUnits]), [
    ['account-sender', 'debit', 1025n],
    ['account-recipient', 'credit', 1000n],
    ['account-fees', 'credit', 25n]
  ]);
  assert.equal(journal.reference, 'transfer-ref');
});

test('transfer journals reject invalid parties and fee-account combinations', () => {
  assert.throws(() => createTransferJournal(transfer({ toAccountId: 'account-sender' })), /must differ/i);
  assert.throws(() => createTransferJournal(transfer({ amountMinorUnits: 0n })), /amount must be positive/i);
  assert.throws(() => createTransferJournal(transfer({ feeMinorUnits: -1n })), /fee cannot be negative/i);
  assert.throws(() => createTransferJournal(transfer({ feeMinorUnits: 10n })), /Fee account ID/i);
  assert.throws(() => createTransferJournal(transfer({ feeAccountId: 'account-fees' })), /requires a positive fee/i);
  assert.throws(() => createTransferJournal(transfer({ feeMinorUnits: 10n, feeAccountId: 'account-sender' })), /must differ from sender/i);
});

test('journal serialization emits decimal strings and can be safely revalidated', () => {
  const journal = createTransferJournal(transfer({ feeMinorUnits: 25n, feeAccountId: 'account-fees' }));
  const serialized = serializeJournal(journal);
  assert.equal(serialized.entries[0].amountMinorUnits, '1025');
  assert.equal(typeof serialized.entries[0].amountMinorUnits, 'string');
  const roundTrip = createJournal(serialized);
  assert.equal(roundTrip.entries[0].amountMinorUnits, 1025n);
  assert.equal(roundTrip.entries[2].amountMinorUnits, 25n);
});
