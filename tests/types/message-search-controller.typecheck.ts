import {
  MessageSearchController,
  type MessageSearchRepositoryPort,
  type MessageSearchTimelinePort,
  type MessageSearchRow
} from '../../src/application/message-search-controller.ts';
const repository: MessageSearchRepositoryPort = {
  searchInConversation: async () => ({ ok: true, value: [{ id: 'm1', body: 'hello' }] })
};
const timeline: MessageSearchTimelinePort = { loadAround: async () => undefined };
const controller = new MessageSearchController({
  repository,
  getConversation: () => ({ id: 'c1', is_secret: false, e2e_mode: 'off' }),
  timeline,
  documentRef: undefined,
  windowRef: { toast: message => { void message; } }
});
const localOnly: MessageSearchRow = { id: 'local-1', _rimLocalOnly: true, timestamp: 1 };
void localOnly;
void controller.run();
void controller.openHit('m1');
// @ts-expect-error a repository is required for server-backed search
new MessageSearchController({ getConversation: () => null, timeline });
