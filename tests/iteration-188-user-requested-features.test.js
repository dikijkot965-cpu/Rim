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
  assert.match(source, /data-previous/);
  assert.match(source, /data-repeat/);
  assert.match(source, /data-create-playlist/);
});

test('search history is local and scoped to the signed-in account', async () => {
  const source = await read('src/application/search-controller-runtime.ts');
  assert.match(source, /rim\.search\.history\.v1:/);
  assert.match(source, /this\.getUser\?\.\(\)\?\.id/);
  assert.match(source, /data-rim-search-history-query/);
  assert.match(source, /this\.saveHistory\(searchInput\?\.value/);
  assert.doesNotMatch(source, /from\('search_history'\)/);
});

test('one shared group/channel create action has delegated handling and visible failure paths', async () => {
  const community = await read('src/composition/community-creation-surface.js');
  const html = await read('index.html');
  assert.match(community, /data-rim-community-submit/);
  assert.match(community, /community\.create\.failed|community\.create\.unhandled/);
  assert.match(community, /\['rimOpenCommunityCreate', open\]/);
  assert.match(html, /id="rimCreateFab"/);
  assert.ok(html.includes('window.rimOpenCommunityCreate()'));
  assert.doesNotMatch(html, /data-create="(?:group|channel)"/);
});

test('channel publish click reports an unbound action and catches async failures', async () => {
  const source = await read('src/application/channel-feed-controller.js');
  assert.match(source, /Публикация недоступна: обработчик не подключён/);
  assert.match(source, /channel\.publish\.ui\.failed/);
  assert.match(source, /actionEl\.disabled = true/);
});

test('chat drafts are saved and restored under an account-and-conversation-specific key', async () => {
  const source = await read('src/composition/conversation-open-surface.js');
  assert.match(source, /rim\.chat\.draft\.v1:/);
  assert.match(source, /keyFor\(previousConversation\?\.id\)/);
  assert.match(source, /storage\?\.setItem\(previousKey, previousDraft\)/);
  assert.match(source, /storage\?\.getItem\(nextKey\)/);
  assert.match(source, /encodeURIComponent\(ownerId\)/);
});

test('Lite Writer groups chapters by section and persists the selected section', async () => {
  const source = await read('src/features/lite-writer.js');
  assert.match(source, /data-new-section/);
  assert.match(source, /rim-writer-section-title/);
  assert.match(source, /doc\.folder/);
  assert.match(source, /id="rimWriterFolder"/);
  assert.match(source, /folder: String\(doc\.folder \|\| 'Основное'\)/);
});

test('Android keyboard viewport events are coalesced instead of using stacked delay timers', async () => {
  const viewport = await read('src/application/viewport-controller.js');
  const html = await read('index.html');
  assert.match(viewport, /scheduleUpdate\(\)/);
  assert.match(viewport, /requestAnimationFrame/);
  assert.match(viewport, /const viewport = win\.visualViewport/);
  assert.match(viewport, /viewport\?\.addEventListener\?\.\(["']resize["']/);
  assert.match(viewport, /viewport\?\.addEventListener\?\.\(["']scroll["']/);
  assert.doesNotMatch(viewport, /\[80, 180, 320, 460\]/);
  assert.match(html, /interactive-widget=resizes-content/);
});

test('music exposes upload progress and operating-system media session actions', async () => {
  const source = await read('src/features/local-music.js');
  assert.match(source, /data-status-progress/);
  assert.match(source, /Облачная копия: файл/);
  assert.match(source, /bindMediaSession\(track, audio\)/);
  assert.match(source, /nexttrack: \(\) => this\.nextTrack/);
  assert.match(source, /previoustrack: \(\) => this\.previousTrack/);
});

test('public search renders stored group and channel avatars', async () => {
  const source = await read('src/application/search-controller-runtime.ts');
  assert.match(source, /async #avatarUrl\(path(?:: unknown)?\)/);
  assert.match(source, /const avatar = await this\.#avatarUrl\(group\.avatar_path\)/);
  assert.match(source, /const avatar = await this\.#avatarUrl\(channel\.avatar_path\)/);
});

test('birth-date visibility is opt-in and enforced by a scoped server RPC', async () => {
  const migration = await read('supabase/migrations/20261129171847_rim_iteration_188_birthdate_visibility.sql');
  const profile = await read('src/application/profile-controller-runtime.ts');
  const social = await read('src/composition/social-surface.js');
  assert.match(migration, /birth_date_visibility in \('private', 'contacts', 'public'\)/);
  assert.match(migration, /security invoker/);
  assert.match(migration, /create policy "Users read visible birth dates"/);
  assert.match(migration, /conversation\.type = 'direct'/);
  assert.match(migration, /revoke all on function public\.rim_get_profile_birthday/);
  assert.match(profile, /Кому показывать дату рождения/);
  assert.match(profile, /birth_date_visibility: birthDateVisibility/);
  assert.match(social, /rim_get_profile_birthday/);
});

test('offline plain-chat cache is encrypted per account and excludes E2E conversations', async () => {
  const cache = await read('src/application/offline-message-cache.js');
  const timeline = await read('src/application/message-timeline-controller.js');
  const surface = (await read('src/composition/message-timeline-surface.js')).replace(/\\\\u([0-9a-f]{4})/gi, (_match, code) => String.fromCharCode(Number.parseInt(code, 16)));
  assert.match(cache, /AES-GCM/);
  assert.match(cache, /generateKey\(\{ name: "AES-GCM", length: 256 \}, false, \["encrypt", "decrypt"\]\)/);
  assert.match(cache, /candidate\.e2e_mode === "off"/);
  assert.match(cache, /candidate\.is_secret !== true/);
  assert.match(cache, /additionalData/);
  assert.match(cache, /aadVersion/);
  assert.match(timeline, /offlineCache\?\.read/);
  assert.match(timeline, /persistOfflineRows/);
  assert.match(surface, /new OfflineMessageCache/);
  assert.match(surface, /rimOfflineChatBanner/);
  assert.match(surface, /Офлайн-копия переписки/);
  assert.match(surface, /onNetworkOnline/);
  assert.match(surface, /offlineFallback/);
});
