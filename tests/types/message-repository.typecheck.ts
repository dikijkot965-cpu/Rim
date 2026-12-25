import {
  MessageRepository,
  messageCursor,
  mergeMessageEvent,
  compareMessages,
  type MessageCursor,
  type MessageRepositoryClient,
  type MessageRow
} from '../../src/infrastructure/supabase/message-repository.ts';

const row: MessageRow = { id: 'm1', created_at: '2026-12-25T10:00:00.000Z', conversation_id: 'c1', body: 'hello' };
const cursor: MessageCursor | null = messageCursor(row);
const merged: MessageRow[] = mergeMessageEvent([row], { eventType: 'UPDATE', new: { ...row, body: 'edited' } });
const order: number = compareMessages(row, row);
const client = null as unknown as MessageRepositoryClient;
const repository = new MessageRepository(client, { pageSize: 40, requestTimeoutMs: 5000 });
void cursor; void merged; void order; void repository;

// @ts-expect-error repository methods require a conversation identifier
void repository.getLatest(42);
// @ts-expect-error cursor identifiers and timestamps are required strings
const invalidCursor: MessageCursor = { id: 1, created_at: 'not-a-string' };
void invalidCursor;
// @ts-expect-error arbitrary event payloads are not accepted as typed realtime events
mergeMessageEvent([row], 'DELETE');
