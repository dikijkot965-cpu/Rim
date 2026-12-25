import { E2EMessageOutboxService, type E2EMessageStorePort, type E2EOutboxUser, type E2ESendText } from '../../src/application/e2e-message-outbox-service.ts';
const store: E2EMessageStorePort = {
  putPendingOutgoing: async row => row,
  listPendingOutgoing: async () => [],
  updateOutgoingDeliveryState: async () => true
};
const user: E2EOutboxUser = { id: 'user-1' };
const sendText: E2ESendText = async (_body, options) => {
  const epoch: number = options.expectedScopeEpoch;
  const e2e: true = options.expectedE2E;
  void epoch; void e2e;
  return { ok: true };
};
const service = new E2EMessageOutboxService({ store, getUser: () => user, sendText, windowRef: { navigator: { onLine: true } } });
void service.enqueueText({ conversationId: 'c1', body: 'ciphertext', scopeType: 'direct', scopeEpoch: 1 });
void service.flush();
// @ts-expect-error encrypted persistence is mandatory
new E2EMessageOutboxService({ getUser: () => user });
// @ts-expect-error verified scope epoch must be numeric
const invalid: E2ESendText = async (_body, options) => ({ ok: options.expectedScopeEpoch === 'one' });
void invalid;
