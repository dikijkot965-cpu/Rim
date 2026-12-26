import type { PresenceClient, PresenceConversation, PresenceChannel, TypingPresenceControllerOptions } from '../../src/application/typing-presence-controller.ts';
import { TypingPresenceController } from '../../src/application/typing-presence-controller.ts';

const conversation: PresenceConversation = { id: 'c1', type: 'direct' };
const options: TypingPresenceControllerOptions = {
  getUser: () => ({ id: 'u1' }),
  getActiveConversation: () => conversation,
  setStatus: (status: string) => { void status; }
};
const controller = new TypingPresenceController(options);
const channel = null as unknown as PresenceChannel;
void channel;
void controller.bind(conversation);
void controller.sendTyping(true);
const client = null as unknown as PresenceClient;
void client;
// @ts-expect-error a realtime adapter must expose a query and channel factory
const invalidClient: PresenceClient = {};
void invalidClient;
