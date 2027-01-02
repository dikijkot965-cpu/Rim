import { bindChatRuntimeSurface, type ChatRuntimeClient, type ChatRuntimeSurfaceDependencies, type ChatRuntimeSurfaceControllers, type ChatRuntimeMessage, type ChatRuntimeConversation, type ChatRuntimeWindow } from '../../src/composition/chat-runtime-surface.ts';

declare const client: ChatRuntimeClient;
declare const messages: ChatRuntimeMessage[];

const dependencies: ChatRuntimeSurfaceDependencies = {
  client,
  getUser: () => ({ id: 'user-1' }),
  getActiveConversation: (): ChatRuntimeConversation => ({ id: 'conversation-1', type: 'direct' }),
  getMessages: () => messages,
  windowRef: window as unknown as ChatRuntimeWindow
};

type ActiveConversationGetter = ChatRuntimeSurfaceDependencies['getActiveConversation'];
// @ts-expect-error A chat runtime conversation requires a stable ID.
const invalidConversation: ActiveConversationGetter = () => ({ type: 'direct' });

type MessageGetter = ChatRuntimeSurfaceDependencies['getMessages'];
// @ts-expect-error A rendered message must carry sender and delivery identity.
const invalidMessages: MessageGetter = () => [{ id: 'message-1' }];

const controllers = null as unknown as ChatRuntimeSurfaceControllers;
void bindChatRuntimeSurface;
void dependencies;
void controllers;
void invalidConversation;
void invalidMessages;
