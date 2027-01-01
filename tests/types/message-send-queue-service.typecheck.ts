import { MessageSendQueueService } from '../../src/application/message-send-queue-service.js';

const queue = new MessageSendQueueService();
const result: Promise<number> = queue.enqueue('conversation-id', async () => 42);
const syncResult: Promise<{ readonly id: string }> = queue.enqueue(17, () => ({ id: 'message-id' }));
const pending: number = queue.pendingCount('conversation-id');
queue.dispose();
void result;
void syncResult;
void pending;

// @ts-expect-error conversation identifiers must be strings or numbers
queue.enqueue({ id: 'conversation-id' }, () => true);
// @ts-expect-error operations must be callable
queue.enqueue('conversation-id', 'not-an-operation');
