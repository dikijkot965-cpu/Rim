import test from 'node:test';
import assert from 'node:assert/strict';
import { MusicMediaConverter } from '../src/features/music-media-converter.js';

const file = (name = 'song.webm', size = 1024) => {
  const blob = new Blob([new Uint8Array(Math.min(size, 2048))], { type: 'audio/webm' });
  Object.defineProperty(blob, 'name', { value: name });
  if (size > 2048) Object.defineProperty(blob, 'size', { value: size });
  return blob;
};

test('media converter remains disabled unless explicitly enabled with an API endpoint', async () => {
  const converter = new MusicMediaConverter({ fetchImpl: async () => { throw new Error('should not call'); } });
  assert.equal(converter.enabled, false);
  await assert.rejects(() => converter.convert(file()), /не включена/);
});

test('media converter posts only the user-selected file and returns an MP3 blob', async () => {
  let requested;
  const converter = new MusicMediaConverter({
    endpoint: 'https://music-api.example.test',
    enabled: true,
    fetchImpl: async (url, options) => {
      requested = { url, options };
      return { ok: true, blob: async () => new Blob(['mp3'], { type: 'audio/mpeg' }) };
    }
  });
  const result = await converter.convert(file('song.webm'));
  assert.equal(requested.url, 'https://music-api.example.test/v1/convert');
  assert.equal(requested.options.method, 'POST');
  assert.equal(requested.options.body instanceof FormData, true);
  assert.equal(requested.options.body.get('file').name, 'song.webm');
  assert.equal(result.type, 'audio/mpeg');
});

test('media converter rejects oversized files before network access', async () => {
  let calls = 0;
  const converter = new MusicMediaConverter({
    endpoint: 'https://music-api.example.test',
    enabled: true,
    fetchImpl: async () => { calls += 1; }
  });
  await assert.rejects(() => converter.convert(file('large.wav', 26 * 1024 * 1024)), /25 МиБ/);
  assert.equal(calls, 0);
});

test('media converter reports provider failures without claiming conversion succeeded', async () => {
  const converter = new MusicMediaConverter({
    endpoint: 'https://music-api.example.test',
    enabled: true,
    fetchImpl: async () => ({ ok: false, status: 422, json: async () => ({ detail: 'Unsupported media' }) })
  });
  await assert.rejects(() => converter.convert(file()), /Unsupported media/);
});
