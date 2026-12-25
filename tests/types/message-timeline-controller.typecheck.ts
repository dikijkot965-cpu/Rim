import { MessageTimelineController, type MessageTimelineOptions, type TimelineMessage } from '../../src/application/message-timeline-controller.ts';
import type { MessageCursor } from '../../src/infrastructure/supabase/message-repository.ts';
declare const options: MessageTimelineOptions;
const controller = new MessageTimelineController(options);
const rows: TimelineMessage[] = options.getMessages();
const cursor: MessageCursor | null = rows.length ? { id: String(rows[0].id), created_at: rows[0].created_at } : null;
const activeId: string | undefined = options.getConversation()?.id;
void cursor; void activeId; void controller.loadLatest(); void controller.catchUp('conversation-1', 'user-1', 1);
// @ts-expect-error a timeline conversation must have an identity
const invalidOptions: MessageTimelineOptions = { ...options, getConversation: () => ({ type: 'direct' }) };
void invalidOptions;
