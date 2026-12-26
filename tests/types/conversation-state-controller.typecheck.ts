import {
  ConversationStateController,
  type ConversationStateControllerOptions,
  type ConversationStateRecord,
  type ConversationStateE2EMessage
} from '../../src/application/conversation-state-controller.js';

declare const options: ConversationStateControllerOptions;
const controller = new ConversationStateController(options);
const rows: ConversationStateRecord[] = controller.sort();
const hydration: Promise<void> = controller.hydrateActivity(['conversation-1'], { render: false });
const unreadRefresh: Promise<void> = controller.refreshUnread(['conversation-1']);
const markRead: Promise<boolean> = controller.markActiveConversationRead();
const e2eMessage: ConversationStateE2EMessage = {
  conversationId: 'secret-1',
  messageId: 'message-1',
  timestamp: 1798118400000
};
const e2eProjection: boolean = controller.noteE2EMessage(e2eMessage);
const realtimeStart: Promise<void> = controller.startRealtime();
const realtimeStop: Promise<void> = controller.stopRealtime();
void rows;
void hydration;
void unreadRefresh;
void markRead;
void e2eProjection;
void realtimeStart;
void realtimeStop;
