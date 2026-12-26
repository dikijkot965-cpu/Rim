import { DirectChatService } from '../src/application/direct-chat-service.ts';
import type { ChatServiceClient } from '../src/domain/chat-service-contracts.ts';

const client = {} as ChatServiceClient;
const service = new DirectChatService({
  client,
  getUser: () => ({ id: 'user-1' }),
  openConversation: async id => { const conversationId: string = id; void conversationId; }
});
void service.startWith('user-2');
// @ts-expect-error The account accessor must be callable.
new DirectChatService({ getUser: 'user-1' });
