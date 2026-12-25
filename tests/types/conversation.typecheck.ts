import {
  conversationActivityTime, conversationSubtitle, displayConversationTitle,
  filterConversations, messagePreview, sortConversationsByActivity,
  type ConversationSummary, type MessagePreviewInput
} from '../../src/domain/conversation.ts';
const chat: ConversationSummary = { id: 'chat-1', type: 'direct', title: 'Диалог', created_at: new Date() };
const ordered: ConversationSummary[] = sortConversationsByActivity([chat]);
const title: string = displayConversationTitle(chat, { display_name: 'Пользователь' });
const subtitle: string = conversationSubtitle(chat);
const activity: number = conversationActivityTime(chat);
const filtered = filterConversations(ordered, 'диалог', { 'chat-1': 'Пользователь' });
const previewInput: MessagePreviewInput = { body: 'hello', image_path: null };
const preview: string = messagePreview(previewInput);
void filtered; void title; void subtitle; void activity; void preview;
// @ts-expect-error conversation titles are textual values
displayConversationTitle({ type: 'group', title: 42 }, undefined);
// @ts-expect-error timestamps must be valid date inputs
conversationActivityTime({ created_at: { seconds: 1 } });
