import { EventBus } from '../../src/core/event-bus.js';

interface AppEvents {
  readonly 'chat:opened': { readonly conversationId: string };
  readonly 'auth:changed': { readonly userId: string | null };
}
const bus = new EventBus<AppEvents>();
const off = bus.on('chat:opened', payload => {
  const id: string = payload.conversationId;
  void id;
});
bus.once('auth:changed', payload => {
  const id: string | null = payload.userId;
  void id;
});
const delivered: number = bus.emit('chat:opened', { conversationId: 'conversation-1' });
bus.clear('auth:changed');
off();
bus.dispose();
void delivered;

// @ts-expect-error event payloads are checked against the declared event map.
bus.emit('chat:opened', { userId: 'user-1' });
// @ts-expect-error unknown event names are rejected.
bus.emit('message:deleted', { messageId: 'message-1' });
// @ts-expect-error handlers receive the payload for their specific event.
bus.on('chat:opened', (payload: { readonly userId: string }) => { void payload; });
