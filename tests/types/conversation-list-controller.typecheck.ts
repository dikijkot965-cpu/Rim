import { ConversationListController, type ConversationListControllerOptions, type ConversationListRecord } from '../../src/application/conversation-list-controller.js';

declare const options: ConversationListControllerOptions;
const controller = new ConversationListController(options);
const rows: ConversationListRecord[] = controller.getConversations();
const refresh: Promise<ConversationListRecord[] | void> = controller.refresh({ resolvePeers: false });
const invalidate: void = controller.invalidate();
void rows;
void refresh;
void invalidate;
