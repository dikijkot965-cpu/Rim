import { bindChatAudience, type BindChatAudienceOptions, type ChatAudienceClient, type ChatAudienceWindow } from '../../src/composition/chat-audience.ts';

declare const client: ChatAudienceClient;
const options: BindChatAudienceOptions = {
  client,
  getUser: () => ({ id: 'user-1' }),
  getActiveConversation: () => ({ id: 'conversation-1', type: 'group' }),
  notify: message => void message,
  windowRef: {} as ChatAudienceWindow
};
const binding = bindChatAudience(options);
void binding.chatInfo.open();
void binding.pinnedMessages.open();
