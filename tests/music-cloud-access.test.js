import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const source = await readFile(new URL('../src/features/local-music.js', import.meta.url), 'utf8');
const remoteStart = source.indexOf('  async remoteTracks() {');
const remoteEnd = source.indexOf('\n  async allMerged()', remoteStart);
const playStart = source.indexOf('  async play(id, audio, { preserveQueue = false } = {}) {');
const playEnd = source.indexOf('\n  async render()', playStart);
const remote = source.slice(remoteStart, remoteEnd);
const play = source.slice(playStart, playEnd);

test('shared music discovery is fail-closed until the E2E-safe SQL migration is present', () => {
  assert.match(remote, /rim_music_shared_tracks_ready/);
  assert.match(remote, /sharedAccessReady = !readiness\?\.error && readiness\?\.data === true/);
  assert.match(remote, /if \(!sharedAccessReady\) query = query\.eq\('user_id', user\.id\)/);
  assert.doesNotMatch(remote, /createSignedUrls|createSignedUrl/);
});

test('cloud Storage rows retain owner and object path while saved catalog links use public provider streams', () => {
  assert.match(remote, /select\('id,user_id,title,artist,file_path/);
  assert.match(remote, /remotePath: row\.file_path/);
  assert.match(remote, /this\.remoteTrackOwners\.set/);
  const storageRows = remote.slice(0, remote.indexOf("client.from('music_catalog_saves')"));
  assert.doesNotMatch(storageRows, /remoteUrl:/);
  assert.ok(remote.includes("sourceType: 'catalog-link'"));
  assert.ok(remote.includes("remoteUrl: row.provider === 'audius' ? this.providers.streamUrl"));
  assert.doesNotMatch(remote, /createSignedUrl|createSignedUrls/);
});

test('remote playback downloads bytes with the current authenticated Storage client', () => {
  assert.match(play, /storage\.from\('music-library'\)\.download\(track\.remotePath\)/);
  assert.match(play, /URL\.createObjectURL\(data\)/);
  assert.match(play, /if \(error\) throw new Error/);
  assert.doesNotMatch(play, /createSignedUrl/);
});

test('shared recipients do not attempt to mutate the track owner cloud statistics', () => {
  assert.match(source, /remoteOwnerId === String\(user\.id\)/);
});
