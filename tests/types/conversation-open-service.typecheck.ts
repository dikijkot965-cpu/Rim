import type {
  ConversationOpenServiceOptions,
  OpenConversationRecord,
  ConversationOpenResult
} from '../../src/application/conversation-open-service.ts';
import { ConversationOpenService } from '../../src/application/conversation-open-service.ts';

const chat: OpenConversationRecord = { id: 'c1', type: 'direct' };
const options: ConversationOpenServiceOptions = {
  getUser: () => ({ id: 'u1' }),
  getConversations: () => [chat],
  setConversations: (rows: OpenConversationRecord[]) => { void rows; },
  beginNavigation: id => id,
  isNavigationCurrent: token => token === 'c1',
  commitSelection: (_token, conversation) => conversation.id === 'c1',
  loadMessages: async conversation => { void conversation.id; },
  subscribeMessages: async options => { void options.force; },
  markRead: async () => {},
  documentRef: { getElementById: () => null }
};
const service = new ConversationOpenService(options);
const result: Promise<ConversationOpenResult> = service.open('c1');
void result;
// @ts-expect-error a navigation token must be committed with a conversation record
const invalidCommit: ConversationOpenServiceOptions['commitSelection'] = (_token, conversation: string) => conversation;
void invalidCommit;
