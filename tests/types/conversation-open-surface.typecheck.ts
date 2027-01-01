import type { BindConversationOpenSurfaceOptions } from '../../src/composition/conversation-open-surface.ts';

const options: BindConversationOpenSurfaceOptions = {
  repository: {
    getAccessibleConversation: async (conversationId: string | number) => ({
      ok: true,
      value: { id: conversationId }
    })
  },
  getUser: () => ({ id: 'user-1' }),
  getConversations: () => [],
  setConversations: () => {},
  getActiveConversation: () => null,
  setActiveConversation: () => {},
  setReplyTarget: () => {}
};

void options;
