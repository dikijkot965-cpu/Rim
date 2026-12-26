import { ProfileRealtimeController } from '../../src/application/profile-realtime-controller.js';

const controller = new ProfileRealtimeController({
  getUser: () => ({ id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' }),
  getConversations: () => [{
    id: 'dm-1',
    type: 'direct',
    other_profile: { id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb' }
  }],
  getActiveConversation: () => null,
  getMessages: () => [{ sender_id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb' }],
  conversationList: { refresh: async options => options.resolvePeers },
  getHeaderSequence: () => 1
});
const ids: string[] = controller.desiredProfileIds();
const applied: boolean = controller.applyProfile({
  id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
  display_name: 'Peer'
});
void ids;
void applied;
void controller.sync();
void controller.dispose();
