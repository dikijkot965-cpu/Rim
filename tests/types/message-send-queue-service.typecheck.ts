import { MessageSendQueueService } from '../../src/application/message-send-queue-service.js';

const queue = new MessageSendQueueService();
const result: Promise<number> = queue.enqueue('conversation-id', async () => 42);
const pending: number = queue.pendingCount('conversation-id');
queue.dispose();
void result;
void pending;
