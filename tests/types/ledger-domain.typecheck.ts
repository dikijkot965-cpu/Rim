import {
  createJournal,
  createTransferJournal,
  serializeJournal
} from '../../src/domain/ledger.ts';
import type {
  CreateJournalInput,
  Journal,
  JournalSide,
  SerializedJournal
} from '../../src/domain/ledger.ts';

const side: JournalSide = 'debit';
const input: CreateJournalInput = {
  transactionId: 'tx-typecheck',
  idempotencyKey: 'idem-typecheck',
  entries: [
    { accountId: 'cash', currencyCode: 'LUNA', side, amountMinorUnits: 10n },
    { accountId: 'revenue', currencyCode: 'LUNA', side: 'credit', amountMinorUnits: 10n }
  ]
};
const journal: Journal = createJournal(input);
const transfer = createTransferJournal({
  transactionId: 'tx-transfer',
  idempotencyKey: 'idem-transfer',
  fromAccountId: 'sender',
  toAccountId: 'recipient',
  currencyCode: 'LUNA',
  amountMinorUnits: 100n
});
const serialized: SerializedJournal = serializeJournal(transfer);

// @ts-expect-error ledger sides are a closed debit/credit union
const invalidSide: JournalSide = 'memo';

void [journal, serialized, invalidSide];
