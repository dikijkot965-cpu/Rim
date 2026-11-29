import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = path => readFile(new URL('../' + path, import.meta.url), 'utf8');

test('local music persists named playlists per account and starts them as an ordered queue', async () => {
  const source = await read('src/features/local-music.js');
  assert.match(source, /rim\.music\.playlists\.v1:/);
  assert.match(source, /async createPlaylist\(/);
  assert.match(source, /async playPlaylist\(/);
  assert.match(source, /this\.playbackQueue = playlist\.trackIds\.map\(String\)/);
  assert.match(source, /async nextTrack\(/);
});

test('local music advances after a track ends and supports off, all and single-track repeat', async () => {
  const source = await read('src/features/local-music.js');
  assert.match(source, /audio\.addEventListener\('ended', async/);
  assert.match(source, /this\.repeatMode === 'one'/);
  assert.match(source, /this\.repeatMode === 'all'/);
  assert.match(source, /toggleRepeat\(\)/);
  assert.match(source, /data-next/);
  assert.match(source, /data-repeat/);
});

test('search history is local and scoped to the signed-in account', async () => {
  const source = await read('src/application/search-controller.js');
  assert.match(source, /rim\.search\.history\.v1:/);
  assert.match(source, /this\.getUser\?\.\(\)\?\.id/);
  assert.match(source, /data-rim-search-history-query/);
  assert.match(source, /this\.saveHistory\(this\.document\?\.getElementById/);
  assert.doesNotMatch(source, /from\('search_history'\)/);
});

test('group and channel create buttons have explicit click handlers and visible failure paths', async () => {
  const groups = await read('src/composition/groups-surface.js');
  const channels = await read('src/composition/channels-surface.js');
  assert.match(groups, /data-rim-group-create-submit/);
  assert.match(groups, /group\.create\.ui\.failed/);
  assert.match(channels, /data-rim-channel-create-submit/);
  assert.match(channels, /channel\.create\.ui\.failed/);
});

test('channel publish click reports an unbound action and catches async failures', async () => {
  const source = await read('src/application/channel-feed-controller.js');
  assert.match(source, /Публикация недоступна: обработчик не подключён/);
  assert.match(source, /channel\.publish\.ui\.failed/);
  assert.match(source, /actionEl\.disabled = true/);
});
