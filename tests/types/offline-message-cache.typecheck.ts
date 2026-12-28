import { OfflineMessageCache } from '../../src/application/offline-message-cache.ts';
import type {
  OfflineCacheConversation,
  OfflineMessageCacheOptions
} from '../../src/application/offline-message-cache.ts';

const ordinary: OfflineCacheConversation = {
  id: 'conversation-1',
  type: 'direct',
  e2e_mode: 'off'
};
const secret: OfflineCacheConversation = {
  id: 'conversation-2',
  type: 'direct',
  is_secret: true,
  e2e_mode: 'required'
};
const options: OfflineMessageCacheOptions = {
  maxMessages: 250,
  logger: { warn: (event, details) => void [event, details] }
};
const cache = new OfflineMessageCache(options);
const readResult: Promise<unknown[]> = cache.read('user-1', ordinary);
const rejectedRead: Promise<unknown[]> = cache.read('user-1', secret);
const writeResult: Promise<boolean> = cache.write('user-1', ordinary, [{ id: 'message-1' }]);
const clearResult: Promise<boolean> = cache.clearConversation('user-1', 'conversation-1');

// @ts-expect-error a bare conversation ID cannot authorize a cache read
const unsafeRead: Promise<unknown[]> = cache.read('user-1', 'conversation-1');
// @ts-expect-error cache conversation IDs are required
const invalidConversation: OfflineCacheConversation = { type: 'direct', e2e_mode: 'off' };

void [readResult, rejectedRead, writeResult, clearResult, unsafeRead, invalidConversation];
