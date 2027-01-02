import type {
  BindConversationOpenSurfaceOptions,
  ConversationOpenSurfaceConversation,
  ConversationOpenSurfaceWindow
} from '../../src/composition/conversation-open-surface.ts';

const conversation: ConversationOpenSurfaceConversation = {
  id: 'conversation-1',
  type: 'direct',
  is_secret: false
};

const options: BindConversationOpenSurfaceOptions = {
  repository: {
    getAccessibleConversation: async conversationId => ({
      ok: true,
      value: { ...conversation, id: conversationId }
    })
  },
  getUser: () => ({ id: 'user-1' }),
  getConversations: () => [conversation],
  setConversations: rows => { void rows; },
  getActiveConversation: () => conversation,
  setActiveConversation: next => { void next; },
  setReplyTarget: target => { void target; },
  resolveChatHeader: async () => ({ title: 'Peer', peer: { id: 'peer-1' } }),
  readReceipts: {
    bind: async conversationId => { void conversationId; },
    unbind: async () => {}
  },
  typingPresence: {
    bind: async active => { void active.id; },
    unbind: async () => {}
  },
  client: {
    auth: {
      onAuthStateChange: () => ({
        data: { subscription: { unsubscribe: () => {} } }
      })
    }
  },
  lifecycle: { add: dispose => { void dispose; } },
  entrypoints: {
    wrap: (_name, factory) => { void factory; }
  },
  windowRef: window as unknown as ConversationOpenSurfaceWindow
};

type UserGetter = BindConversationOpenSurfaceOptions['getUser'];
// @ts-expect-error A conversation user must have a stable identifier.
const invalidUserGetter: UserGetter = () => ({ username: 'missing-id' });

type ReceiptPort = NonNullable<BindConversationOpenSurfaceOptions['readReceipts']>;
// @ts-expect-error Read receipts are bound to a conversation identifier, not a Date.
const invalidReceiptPort: ReceiptPort = { bind: (id: Date) => { void id; } };

void options;
void invalidUserGetter;
void invalidReceiptPort;
