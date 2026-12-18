import test from 'node:test';
import assert from 'node:assert/strict';
import { YouTubeMusicCatalog } from '../src/features/youtube-music-catalog.js';
import { MusicProviderRegistry } from '../src/features/music-provider-registry.js';

const response = tracks => ({ ok: true, status: 200, json: async () => ({ tracks }) });

test('YouTube Music catalog normalizes metadata without exposing a stream or download URL', async () => {
  const catalog = new YouTubeMusicCatalog({
    endpoint: 'https://music-api.example.test',
    fetchImpl: async url => {
      const parsed = new URL(url);
      assert.equal(parsed.pathname, '/v1/search');
      assert.equal(parsed.searchParams.get('query'), 'Example Song');
      return response([{ videoId: 'abcdefghijk', title: 'Example Song', artists: [{ name: 'Artist' }], durationSeconds: 185, kind: 'video' }]);
    }
  });
  const [track] = await catalog.search(' Example Song ');
  assert.equal(track.id, 'ytm:abcdefghijk');
  assert.equal(track.artist, 'Artist');
  assert.equal(track.duration, 185);
  assert.equal(track.kind, 'video');
  assert.equal(track.source, 'YouTube Music');
  assert.equal(track.isStreamable, false);
  assert.equal(track.isDownloadable, false);
  assert.equal(track.permalink, 'https://music.youtube.com/watch?v=abcdefghijk');
});

test('YouTube Music catalog rejects unsafe identifiers and non-HTTPS artwork', () => {
  const catalog = new YouTubeMusicCatalog({
    endpoint: 'https://music-api.example.test',
    fetchImpl: async () => response([])
  });
  assert.equal(catalog.normalizeTrack({ videoId: 'bad/id', title: 'Song' }), null);
  const track = catalog.normalizeTrack({
    videoId: 'abcdefghijk',
    title: 'Song',
    artworkUrl: 'http://insecure.example.test/image.jpg'
  });
  assert.equal(track.artworkUrl, '');
});

test('YouTube Music catalog enforces HTTPS for remote endpoints', () => {
  assert.throws(() => new YouTubeMusicCatalog({
    endpoint: 'http://music-api.example.test',
    fetchImpl: async () => response([])
  }), /HTTPS/);
});

test('YouTube Music catalog skips network calls for empty query and unsupported offset', async () => {
  let calls = 0;
  const catalog = new YouTubeMusicCatalog({
    endpoint: 'https://music-api.example.test',
    fetchImpl: async () => { calls += 1; return response([]); }
  });
  assert.deepEqual(await catalog.search('  '), []);
  assert.deepEqual(await catalog.search('song', { offset: 20 }), []);
  assert.equal(calls, 0);
});

test('YouTube Music is the exclusive search catalog and Audius is not used as a fallback', async () => {
  let audiusSearches = 0;
  const registry = new MusicProviderRegistry({
    audius: {
      search: async () => { audiusSearches += 1; return [{ id: '1', source: 'Audius' }]; },
      streamUrl: () => '/stream',
      downloadUrl: () => '/download'
    },
    youtubeMusic: { search: async () => { throw new Error('offline'); } }
  });
  await assert.rejects(() => registry.search('song'), /offline/);
  assert.equal(audiusSearches, 0);
  assert.equal(registry.streamUrl({ provider: 'audius' }), '/stream');
  assert.equal(registry.downloadUrl({ provider: 'audius' }), '/download');
});

test('provider registry never returns download or stream URLs for YouTube Music results', async () => {
  const registry = new MusicProviderRegistry({
    audius: { search: async () => [], streamUrl: () => null, downloadUrl: () => null },
    youtubeMusic: { search: async () => [{ id: 'ytm:abcdefghijk', source: 'YouTube Music', provider: 'youtube-music' }] }
  });
  const [track] = await registry.search('song');
  assert.equal(track.provider, 'youtube-music');
  assert.equal(registry.streamUrl(track), null);
  assert.equal(registry.downloadUrl(track), null);
});

test('YouTube Music links are constrained to the expected provider host and video id', () => {
  const catalog = new YouTubeMusicCatalog({
    endpoint: 'https://music-api.example.test',
    fetchImpl: async () => response([])
  });
  const malicious = catalog.normalizeTrack({
    videoId: 'abcdefghijk',
    title: 'Song',
    url: 'https://attacker.example/watch?v=abcdefghijk'
  });
  assert.equal(malicious.permalink, 'https://music.youtube.com/watch?v=abcdefghijk');
  const valid = catalog.normalizeTrack({
    videoId: 'abcdefghijk',
    title: 'Song',
    url: 'https://music.youtube.com/watch?v=abcdefghijk'
  });
  assert.equal(valid.permalink, 'https://music.youtube.com/watch?v=abcdefghijk');
});
