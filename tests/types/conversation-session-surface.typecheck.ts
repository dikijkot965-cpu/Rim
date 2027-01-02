import {
  bindConversationSessionSurface,
  type ConversationSessionClient,
  type ConversationSessionConversation,
  type ConversationSessionMessage,
  type ConversationSessionSurfaceDependencies,
  type ConversationSessionWindow
} from '../../src/composition/conversation-session-surface.ts';

declare const repository: ConversationSessionSurfaceDependencies['repository'];
declare const client: ConversationSessionClient;
declare const conversations: ConversationSessionConversation[];
declare const messages: ConversationSessionMessage[];

const dependencies: ConversationSessionSurfaceDependencies = {
  repository,
  client,
  getConversations: () => conversations,
  getUser: () => ({ id: 'user-1' }),
  getActiveConversation: () => conversations[0] || null,
  getMessages: () => messages,
  avatarUrlFor: async () => null,
  windowRef: window as unknown as ConversationSessionWindow
};

type ActiveConversationGetter = ConversationSessionSurfaceDependencies['getActiveConversation'];
// @ts-expect-error Active conversations must retain a stable identifier.
const invalidActiveConversation: ActiveConversationGetter = () => ({ type: 'direct' });

type ProfileAvatarResolver = ConversationSessionSurfaceDependencies['avatarUrlFor'];
// @ts-expect-error Avatar resolution requires a typed peer record or null.
const invalidAvatarResolver: ProfileAvatarResolver = async (_peer: number) => null;

void bindConversationSessionSurface;
void dependencies;
void invalidActiveConversation;
void invalidAvatarResolver;
