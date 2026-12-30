import test from 'node:test';
import assert from 'node:assert/strict';
import { createAndroidMusicBridge, getAndroidMusicBridge } from '../src/features/android-music-bridge.js';

function fakeBridge(respond) {
  const bridge = {
    listener: null,
    addEventListener(type, listener) { if (type === 'message') this.listener = listener; },
    postMessage(raw) {
      const request = JSON.parse(raw);
      queueMicrotask(() => this.listener?.({ data: JSON.stringify(respond(request)) }));
    }
  };
  return bridge;
}

test('Android music bridge multiplexes request IDs and caches one client per native bridge', async () => {
  const bridge = fakeBridge(request => ({
    id: request.id,
    ok: true,
    result: request.method === 'hasAudioPermission' ? { granted: true } : [{ id: 'track-1' }]
  }));
  const client = createAndroidMusicBridge(bridge);
  assert.ok(client);
  assert.equal(createAndroidMusicBridge(bridge), client);
  assert.equal(await client.hasAudioPermission(), true);
  assert.deepEqual(await client.listAudio(), [{ id: 'track-1' }]);
  assert.equal(await client.saveAudio({ fileName: 'track.mp3', mimeType: 'audio/mpeg', base64: 'bXAz' }) instanceof Object, true);
});

test('Android music bridge rejects native errors and ignores malformed or unrelated messages', async () => {
  let listener;
  const bridge = {
    addEventListener(type, callback) { listener = callback; },
    postMessage(raw) {
      const request = JSON.parse(raw);
      listener({ data: '{malformed' });
      listener({ data: JSON.stringify({ id: 'unrelated', ok: true }) });
      queueMicrotask(() => listener({ data: JSON.stringify({ id: request.id, ok: false, error: 'permission denied' }) }));
    }
  };
  const client = createAndroidMusicBridge(bridge);
  await assert.rejects(() => client.requestAudioPermission(), /permission denied/);
});

test('Android music bridge rejects unsupported transports and returns the native client when configured', () => {
  assert.equal(createAndroidMusicBridge(null), null);
  const bridge = fakeBridge(() => ({ ok: true }));
  globalThis.RIMNativeMusic = bridge;
  try { assert.ok(getAndroidMusicBridge()); }
  finally { delete globalThis.RIMNativeMusic; }
});
