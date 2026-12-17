import test from 'node:test';
import assert from 'node:assert/strict';
import { AudiusCatalog } from '../src/features/audius-catalog.js';

const response = data => ({ ok: true, status: 200, json: async () => ({ data }) });

test('Audius search normalizes track metadata and clamps result limits', async () => {
  let requested;
  const catalog = new AudiusCatalog({
    fetchImpl: async url => { requested = new URL(url); return response([{
      id: 'track/1',
      title: '  Example Song ',
      user: { name: 'Example Artist' },
      artwork: { '150x150': 'https://cdn.example.test/art.jpg' },
      duration: 183,
      is_downloadable: true,
      is_streamable: true,
      permalink: 'https://audius.co/example/song'
    }]); }
  });
  const rows = await catalog.search('  Example Song ', { limit: 500, offset: -3 });
  assert.equal(requested.searchParams.get('query'), 'Example Song');
  assert.equal(requested.searchParams.get('limit'), '30');
  assert.equal(requested.searchParams.get('offset'), '0');
  assert.equal(rows[0].artist, 'Example Artist');
  assert.equal(rows[0].duration, 183);
  assert.equal(rows[0].isDownloadable, true);
  assert.equal(rows[0].artworkUrl, 'https://cdn.example.test/art.jpg');
});

test('Audius stream and download URLs are direct provider URLs, not RIM proxy URLs', () => {
  const catalog = new AudiusCatalog({ fetchImpl: async () => response([]) });
  const track = { id: 'a/b', title: 'Song', artist: 'Artist', isStreamable: true, isDownloadable: true };
  assert.equal(catalog.streamUrl(track), 'https://api.audius.co/v1/tracks/a%2Fb/stream');
  const download = new URL(catalog.downloadUrl(track));
  assert.equal(download.pathname, '/v1/tracks/a%2Fb/download');
  assert.equal(download.searchParams.get('filename'), 'Artist - Song');
});

test('Audius download URL is offered for every catalog track and provider decides availability', () => {
  const catalog = new AudiusCatalog({ fetchImpl: async () => response([]) });
  const url = new URL(catalog.downloadUrl({ id: '123', artist: 'Artist', title: 'Song', isDownloadable: false }));
  assert.equal(url.pathname, '/v1/tracks/123/download');
  assert.equal(url.searchParams.get('filename'), 'Artist - Song');
  assert.equal(catalog.downloadUrl({ id: '123', isDownloadable: true }) !== null, true);
  assert.equal(catalog.downloadUrl({ isDownloadable: true }), null);
  assert.equal(catalog.streamUrl({ id: '123', isStreamable: false }), null);
});

test('Audius search handles empty input without making a network request', async () => {
  let calls = 0;
  const catalog = new AudiusCatalog({ fetchImpl: async () => { calls += 1; return response([]); } });
  assert.deepEqual(await catalog.search('   '), []);
  assert.equal(calls, 0);
});

test('Audius search fails with a bounded actionable message on provider errors', async () => {
  const catalog = new AudiusCatalog({ fetchImpl: async () => ({ ok: false, status: 429 }) });
  await assert.rejects(() => catalog.search('song'), /ограничил частоту поиска/);
});


test('Audius catalog binds the native global fetch receiver', async () => {
  const originalFetch = globalThis.fetch;
  const calls = [];
  const nativeLikeFetch = function (url, options) {
    assert.equal(this, globalThis);
    calls.push({ url, options });
    return Promise.resolve(response([]));
  };
  globalThis.fetch = nativeLikeFetch;
  try {
    const catalog = new AudiusCatalog();
    await catalog.search('receiver check');
    assert.equal(calls.length, 1);
    assert.match(calls[0].url, /tracks\/search/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
