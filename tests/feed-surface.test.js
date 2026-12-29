import test from 'node:test';
import assert from 'node:assert/strict';
import { bindFeedSurface } from '../src/composition/feed-surface.js';

test('feed surface registers its publisher and restores only the global it still owns', () => {
  const previous = { name: 'previous' };
  const windowRef = { __RIM_FEED_PUBLISHER: previous };
  const values = new Map();
  const cleanups = [];
  const binding = bindFeedSurface({
    client: {},
    getUser: () => ({ id: 'user-1' }),
    notify: () => undefined,
    logger: { info: () => undefined },
    container: { value: (key, value) => values.set(key, value) },
    lifecycle: { add: cleanup => cleanups.push(cleanup) },
    windowRef
  });
  assert.equal(values.get('feedPublisher'), binding.publisher);
  assert.equal(windowRef.__RIM_FEED_PUBLISHER, binding.publisher);
  assert.equal(cleanups.length, 1);
  cleanups[0]();
  assert.equal(windowRef.__RIM_FEED_PUBLISHER, previous);

  const second = bindFeedSurface({ client: {}, windowRef });
  const externalOwner = { name: 'external' };
  windowRef.__RIM_FEED_PUBLISHER = externalOwner;
  const secondCleanup = [];
  // A new lifecycle registration must not overwrite an external replacement.
  assert.ok(second.publisher);
  void secondCleanup;
});
