import type { ReadReceiptClient, ReadReceiptMessage } from '../../src/application/read-receipt-controller.ts';
import { isMessageRead, isOwnMessage, latestPeerReadTimestamp } from '../../src/application/read-receipt-controller.ts';
const message: ReadReceiptMessage = { id: 'm1', sender_id: 'u1', created_at: '2026-12-26T10:00:00Z' };
const query = { select: () => query, eq: () => query, neq: () => query, then: (resolve: (value: {data: unknown; error: Error | null}) => unknown) => Promise.resolve({data: [], error: null}).then(resolve) };
const channel = { on: () => channel, subscribe: () => channel };
const client: ReadReceiptClient = { from: () => query, channel: () => channel, removeChannel: async () => undefined };
void client; void isOwnMessage(message, 'u1'); void isMessageRead(message, Date.now()); void latestPeerReadTimestamp([{last_read_at: '2026-12-26T10:00:00Z'}]);
// @ts-expect-error the adapter must implement all typed query and realtime methods
const invalidClient: ReadReceiptClient = {};
void invalidClient;
