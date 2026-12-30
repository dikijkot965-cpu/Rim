import {
  mergeRimE2ETimelineMessages,
  toRimE2ETimelineMessage,
  type E2ELocalMessageInput,
  type RimE2ETimelineMessage,
  type RimTimelineRow
} from '../../src/security/e2e/e2e-timeline-adapter.js';

const local: E2ELocalMessageInput = {
  messageId: 'local-id',
  conversationId: 'conversation-id',
  senderId: 'user-id',
  timestamp: 0,
  deliveryState: 'pending'
};
const mapped: RimE2ETimelineMessage | null = toRimE2ETimelineMessage(local, 'user-id');
const merged: RimTimelineRow[] = mergeRimE2ETimelineMessages(
  [{ id: 'server-id', created_at: '2026-12-30T00:00:00.000Z' }],
  [local],
  'user-id'
);
void mapped;
void merged;
