import {
  MessageListRenderer,
  buildMessageArticleHtml,
  buildMessageActionSheetHtml,
  isSwipeReplyGesture,
  type MessageRendererMessage,
  type MessageRendererOptions
} from '../../src/application/message-list-renderer.js';

declare const options: MessageRendererOptions;
const renderer = new MessageListRenderer(options);
const message: MessageRendererMessage = {
  id: 'message-1',
  sender_id: 'user-1',
  body: 'Typed message',
  created_at: '2026-12-26T12:00:00.000Z'
};
const html: string = buildMessageArticleHtml(message, { currentUserId: 'user-1' });
const actionSheet: string = buildMessageActionSheetHtml(message.id, true, 'direct');
const gesture: boolean = isSwipeReplyGesture({ x: 120, y: 20 }, { x: 40, y: 22 });
const render: Promise<void> = renderer.render();
const deliveryContext: void = renderer.setDeliveryContext({ peerReadAt: 1798118400000, receiptsEnabled: true });
const dispose: void = renderer.dispose();
void html;
void actionSheet;
void gesture;
void render;
void deliveryContext;
void dispose;
