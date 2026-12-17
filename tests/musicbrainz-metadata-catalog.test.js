import test from 'node:test';
import assert from 'node:assert/strict';
import { MusicBrainzMetadataCatalog } from '../src/features/musicbrainz-metadata-catalog.js';

const response = recordings => ({ ok: true, status: 200, json: async () => ({ recordings }) });

test('MusicBrainz metadata client normalizes recording fields and clamps limits', async () => {
  let requested;
  const catalog = new MusicBrainzMetadataCatalog({
    endpoint: 'https://music-api.example.test',
    fetchImpl: async url => {
      requested = new URL(url);
      return response([{ id: 'mbid-1', title: ' Song ', artist: 'Artist', firstReleaseDate: '2024-02-01', lengthMs: 180000, score: 99 }]);
    }
  });
  const [recording] = await catalog.search('song', { limit: 50 });
  assert.equal(requested.pathname, '/v1/metadata');
  assert.equal(requested.searchParams.get('limit'), '10');
  assert.equal(recording.title, 'Song');
  assert.equal(recording.firstReleaseDate, '2024-02-01');
  assert.equal(recording.score, 99);
  assert.equal(recording.source, 'MusicBrainz');
});

test('MusicBrainz rejects invalid dates and empty recording titles', () => {
  const catalog = new MusicBrainzMetadataCatalog({
    endpoint: 'https://music-api.example.test',
    fetchImpl: async () => response([])
  });
  assert.equal(catalog.normalizeRecording({ title: 'Song', firstReleaseDate: 'not-a-date' }).firstReleaseDate, '');
  assert.equal(catalog.normalizeRecording({ title: '  ' }), null);
});

test('MusicBrainz chooses a title-and-artist match rather than an unrelated recording', () => {
  const catalog = new MusicBrainzMetadataCatalog({
    endpoint: 'https://music-api.example.test',
    fetchImpl: async () => response([])
  });
  const match = catalog.bestMatch(
    { title: 'Example Song', artist: 'The Artist' },
    [
      { title: 'Example Song Live', artist: 'Other', score: 100 },
      { title: 'Example Song', artist: 'The Artist', score: 95 }
    ]
  );
  assert.equal(match.artist, 'The Artist');
  assert.equal(match.matchConfidence >= 0.9, true);
});

test('MusicBrainz does not attach a low-confidence title mismatch', () => {
  const catalog = new MusicBrainzMetadataCatalog({
    endpoint: 'https://music-api.example.test',
    fetchImpl: async () => response([])
  });
  assert.equal(catalog.bestMatch({ title: 'Original', artist: 'Artist' }, [
    { title: 'Unrelated Recording', artist: 'Artist', score: 20 }
  ]), null);
});

test('MusicBrainz client is disabled until a server endpoint is configured', async () => {
  let calls = 0;
  const catalog = new MusicBrainzMetadataCatalog({ fetchImpl: async () => { calls += 1; return response([]); } });
  assert.deepEqual(await catalog.search('song'), []);
  assert.equal(calls, 0);
});

test('MusicBrainz refuses same-title matches with a different artist when an artist is known', () => {
  const catalog = new MusicBrainzMetadataCatalog({
    endpoint: 'https://music-api.example.test',
    fetchImpl: async () => response([])
  });
  assert.equal(catalog.bestMatch({ title: 'Same Song', artist: 'Original Artist' }, [
    { title: 'Same Song', artist: 'Different Artist', score: 100 }
  ]), null);
});
