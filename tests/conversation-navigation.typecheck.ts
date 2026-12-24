import {
  ConversationNavigationController,
  type ConversationIdentity,
  type ConversationNavigationToken
} from '../src/application/conversation-navigation-controller.ts';
import {
  ConversationOpenCoordinator,
  type ConversationOpenAfterContext
} from '../src/application/conversation-open-coordinator.ts';

interface Chat extends ConversationIdentity {
  readonly id: string;
  readonly type: 'direct' | 'group';
}

const navigation = new ConversationNavigationController<Chat>({
  getActiveConversation: () => null,
  setActiveConversation: (conversation: Chat) => { void conversation.type; },
  setReplyTarget: target => { void target; },
  onCommit: (next, previous) => {
    const currentId: string = next.id;
    const previousId: string | undefined = previous?.id;
    void currentId;
    void previousId;
  }
});

const token: ConversationNavigationToken | null = navigation.begin('chat-1');
if (token) navigation.commit(token, { id: 'chat-1', type: 'direct' });

// @ts-expect-error A navigation commit must carry a conversation identity.
navigation.commit(token, { type: 'direct' });

const open = new ConversationOpenCoordinator<string>({
  beforeOpen: async ({ id, sequence }) => {
    const conversationId: string = id;
    const requestSequence: number = sequence;
    void conversationId;
    return requestSequence > 0;
  },
  afterOpen: async (context: ConversationOpenAfterContext<string>) => {
    const conversationId: string = context.id;
    const current: boolean = context.isCurrent();
    void conversationId;
    void context.result;
    void current;
  }
});

void open.open({
  id: 'chat-2',
  opener: async id => ({ ok: true, value: { id } })
});

// @ts-expect-error This coordinator accepts string conversation IDs only.
void open.open({ id: 42, opener: async () => ({ ok: true }) });
