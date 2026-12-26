import test from 'node:test';
import assert from 'node:assert/strict';
import { PeerAvatarService } from '../src/application/peer-avatar-service.js';

test('urlFor returns https avatar_url as-is', async () => {
  const service = new PeerAvatarService({ storage: { from() { return {}; } } });
  const url = await service.urlFor({ avatar_url: 'https://cdn.example/a.png' });
  assert.equal(url, 'https://cdn.example/a.png');
});

test('apply paints initial when no avatar', async () => {
  const service = new PeerAvatarService({ storage: { from() { return {}; } } });
  const node = {
    isConnected: true,
    dataset: {},
    replaceChildren() { this.children = []; },
    textContent: ''
  };
  await service.apply(node, {}, 'ад', 0);
  assert.equal(node.textContent, 'А');
});

test('header avatar image is eagerly requested to avoid a placeholder flash', async () => {
  const previousDocument = globalThis.document;
  const image = { style: {}, setAttribute() {} };
  globalThis.document = { createElement: tag => tag === 'img' ? image : null };
  try {
    const service = new PeerAvatarService({ storage: { from: () => ({}) } });
    service.urlFor = async () => 'https://cdn.example/avatar.png';
    const node = {
      isConnected: true, dataset: {},
      replaceChildren() { this.children = []; },
      append(child) { this.child = child; }
    };
    await service.apply(node, { avatar_url: 'https://cdn.example/avatar.png' }, 'A', 0);
    assert.equal(image.loading, 'eager');
    assert.equal(image.fetchPriority, 'high');
    assert.equal(image.src, 'https://cdn.example/avatar.png');
  } finally { globalThis.document = previousDocument; }
});

test('header avatar retains its fallback until the eager image loads', async () => {
  const previousDocument = globalThis.document;
  let image;
  globalThis.document = { createElement: () => (image = { style: {}, complete: false }) };
  try {
    const service = new PeerAvatarService({ storage: { from: () => ({}) } });
    service.urlFor = async () => 'https://cdn.example/avatar.png';
    const node = {
      isConnected: true, dataset: {}, textContent: 'П',
      replaceChildren(...children) { this.children = children; }
    };
    await service.apply(node, { avatar_url: 'https://cdn.example/avatar.png' }, 'A', 0);
    assert.equal(node.textContent, 'П');
    assert.equal(node.children, undefined);
    image.onload();
    assert.equal(node.children[0], image);
  } finally { globalThis.document = previousDocument; }
});

test('stale sequence skips paint', async () => {
  const service = new PeerAvatarService({
    storage: {
      from() {
        return {
          createSignedUrl: async () => ({ data: { signedUrl: 'https://x/a.png' }, error: null })
        };
      }
    }
  });
  service.setHeaderSequence(1);
  const node = {
    isConnected: true,
    dataset: {},
    replaceChildren() { this.replaced = true; },
    append() { this.appended = true; }
  };
  await service.apply(node, { avatar_path: 'p/a.png' }, 'П', 0);
  assert.equal(node.replaced, undefined);
  assert.equal(node.appended, undefined);
});


test('urlFor batches concurrent avatar paths into one signed-URL request and deduplicates paths', async () => {
  const calls = [];
  const service = new PeerAvatarService({
    storage: {
      from(bucket) {
        assert.equal(bucket, 'avatars');
        return {
          async createSignedUrls(paths, ttl) {
            calls.push({ paths, ttl });
            return { data: paths.map(path => ({ path, signedUrl: `https://cdn.example/${path}` })), error: null };
          }
        };
      }
    }
  });
  const urls = await Promise.all([
    service.urlFor({ avatar_path: 'users/a.png' }),
    service.urlFor({ avatar_path: 'users/b.png' }),
    service.urlFor({ avatar_path: 'users/a.png' })
  ]);
  assert.deepEqual(urls, [
    'https://cdn.example/users/a.png',
    'https://cdn.example/users/b.png',
    'https://cdn.example/users/a.png'
  ]);
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].paths, ['users/a.png', 'users/b.png']);
});

test('dispose settles an in-flight signed URL request and prevents cache repopulation', async () => {
  let complete;
  const service = new PeerAvatarService({
    storage: {
      from: () => ({
        createSignedUrls: () => new Promise(resolve => { complete = resolve; })
      })
    }
  });
  const pending = service.urlFor({ avatar_path: 'users/pending.png' });
  await Promise.resolve();
  assert.equal(typeof complete, 'function');
  service.dispose();
  assert.equal(await pending, null);
  complete({ data: [{ path: 'users/pending.png', signedUrl: 'https://cdn.example/stale.png' }] });
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(service.cache.size, 0);
  assert.equal(await service.urlFor({ avatar_path: 'users/pending.png' }), null);
});

test('dispose before the scheduled batch flush settles queued requests without storage access', async () => {
  let storageCalls = 0;
  const service = new PeerAvatarService({
    storage: { from: () => { storageCalls += 1; return {}; } }
  });
  const pending = service.urlFor({ avatar_path: 'users/queued.png' });
  service.dispose();
  assert.equal(await pending, null);
  await Promise.resolve();
  assert.equal(storageCalls, 0);
});

test('urlFor accepts a raw signed URL batch result from a structural storage adapter', async () => {
  const service = new PeerAvatarService({
    storage: {
      from: () => ({
        createSignedUrls: async paths => paths.map(path => ({
          path,
          signedUrl: `https://cdn.example/raw/${path}`
        }))
      })
    }
  });
  assert.equal(await service.urlFor({ avatar_path: 'users/raw.png' }), 'https://cdn.example/raw/users/raw.png');
});
