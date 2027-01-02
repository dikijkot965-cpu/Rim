import type {
  BindSocialSurfaceOptions,
  SocialSurfaceConversation,
  SocialSurfaceMessage,
  SocialSurfaceUser,
  SocialSurfaceWindow
} from '../../src/composition/social-surface.ts';

const user: SocialSurfaceUser = { id: 'user-1' };
const conversation: SocialSurfaceConversation = { id: 'conversation-1', type: 'group', title: 'Group' };
const message: SocialSurfaceMessage = { id: 'message-1', conversation_id: 'conversation-1', created_at: '2027-01-02T00:00:00.000Z' };

const windowContract: SocialSurfaceWindow = {
  showModal: (html: string) => html.length > 0,
  openConversation: async id => String(id)
};

const validOptions: BindSocialSurfaceOptions = {
  getUser: () => user,
  getConversations: () => [conversation],
  getMessages: () => [message],
  getActiveConversation: () => conversation,
  windowRef: windowContract,
  notify: (value: string) => value.length
};

// @ts-expect-error a social user must have a stable identifier
const missingUserId: SocialSurfaceUser = {};
// @ts-expect-error identifiers cannot be booleans
const invalidUserId: SocialSurfaceUser = { id: true };
// @ts-expect-error message records require an identifier
const missingMessageId: SocialSurfaceMessage = { conversation_id: 'conversation-1' };

void validOptions;
void missingUserId;
void invalidUserId;
void missingMessageId;
