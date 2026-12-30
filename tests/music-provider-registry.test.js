import test from 'node:test';
import assert from 'node:assert/strict';
import { MusicProviderRegistry } from '../src/features/music-provider-registry.js';

test('music provider registry normalizes provider tags and removes duplicate provider IDs', async () => {
  const registry = new MusicProviderRegistry({
    youtubeMusic: { search: async () => [{ id: '1', title: 'Track' }, { id: '1', title: 'Duplicate' }, { id: '2', title: 'Other' }] },
    audius: { streamUrl: () => null, downloadUrl: () => null },
    musicBrainz: { search: async () => [], bestMatch: () => null }
  });
  const rows = await registry.search('track');
  assert.deepEqual(rows.map(row => [row.id, row.provider]), [['1', 'youtube-music'], ['2', 'youtube-music']]);
});

test('music provider registry skips first-page-only provider for later offsets', async () => {
  let calls = 0;
  const registry = new MusicProviderRegistry({
    youtubeMusic: { search: async () => { calls += 1; return []; } }
  });
  assert.deepEqual(await registry.search('track', { offset: 20 }), []);
  assert.equal(calls, 0);
});

test('music provider registry preserves provider failures when every catalog fails', async () => {
  const registry = new MusicProviderRegistry({
    youtubeMusic: { search: async () => { throw new Error('catalog unavailable'); } }
  });
  await assert.rejects(() => registry.search('track'), error => {
    assert.match(error.message, /catalog unavailable/);
    assert.equal(error.providerFailures, 1);
    return true;
  });
});

test('music metadata lookup and Audius URLs are restricted to matching track providers', async () => {
  let query;
  const registry = new MusicProviderRegistry({
    musicBrainz: {
      search: async value => { query = value; return [{ id: 'recording' }]; },
      bestMatch: (_track, recordings) => recordings[0]
    },
    audius: {
      streamUrl: track => 'stream:' + track.id,
      downloadUrl: track => 'download:' + track.id
    }
  });
  assert.equal((await registry.lookupMetadata({ id: '1', title: 'Song', artist: 'Artist' })).id, 'recording');
  assert.equal(query, 'Song Artist');
  assert.equal(registry.streamUrl({ id: 'a', provider: 'audius' }), 'stream:a');
  assert.equal(registry.downloadUrl({ id: 'a', source: 'Audius' }), 'download:a');
  assert.equal(registry.streamUrl({ id: 'b', provider: 'youtube-music' }), null);
});
