import type { MessageCursor, MessageInsert, MessageRow, RepositoryResult, SupabaseMessageClient } from '../../src/infrastructure/supabase/message-repository.ts';
import { compareMessages, mergeMessageEvent, messageCursor } from '../../src/infrastructure/supabase/message-repository.ts';
import type { SendDecision } from '../../src/domain/send-policy.ts';
import { evaluateSendAllowed, recordSendTimestamp } from '../../src/domain/send-policy.ts';
declare const row: MessageRow;
declare const client: SupabaseMessageClient;
const cursor: MessageCursor | null = messageCursor(row);
const insert: MessageInsert = { conversation_id: 'c1', sender_id: 'u1', body: 'hello' };
const result: RepositoryResult<MessageRow[]> = { ok: true, value: [row] };
const ordered: number = compareMessages(row, row);
const merged: MessageRow[] = mergeMessageEvent([row], { eventType: 'UPDATE', new: { id: row.id, body: 'edited' } });
const decision: SendDecision = evaluateSendAllowed([], Date.now());
const timestamps: number[] = recordSendTimestamp([], Date.now());
void cursor; void insert; void result; void ordered; void merged; void decision; void timestamps; void client;
// @ts-expect-error conversation_id is mandatory
const invalidInsert: MessageInsert = { sender_id: 'u1', body: 'hello' };
// @ts-expect-error cursor identifiers are both mandatory
const invalidCursor: MessageCursor = { created_at: new Date().toISOString() };
void invalidInsert; void invalidCursor;
