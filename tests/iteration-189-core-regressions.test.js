import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');

test('design bootstrap binds once and does not poll the channel composer every 1.5 seconds', () => {
  const html = read('index.html');
  assert.match(html, /let designBindingsInstalled = false/);
  assert.match(html, /if \(designBindingsInstalled\) return/);
  assert.doesNotMatch(html, /setTimeout\(bind,\s*(800|2500)\)/);
  assert.doesNotMatch(html, /setInterval\(updateChannelFeedChipVisibility/);
  assert.match(html, /window\.rimUpdateChannelFeedChipVisibility = updateChannelFeedChipVisibility/);
  const open = read('src/composition/conversation-open-surface.js');
  assert.match(open, /win\.rimUpdateChannelFeedChipVisibility\?\.\(\)/);
});

test('group and channel create actions are delegated from the persistent modal root', () => {
  const groups = read('src/composition/groups-surface.js');
  const channels = read('src/composition/channels-surface.js');
  assert.match(groups, /modalRoot\?\.addEventListener\?\.\('click', onGroupCreateSubmit\)/);
  assert.match(channels, /modalRoot\?\.addEventListener\?\.\('click', onChannelCreateSubmit\)/);
});

test('voice recording stop is separate from sending and previews remain chat-scoped', () => {
  const voice = read('src/application/voice-message-controller.js');
  assert.match(voice, /this\.preview = \{ blob, durationSeconds: duration \}/);
  assert.match(voice, /async sendPreview\(\)/);
  assert.match(voice, /async discardPreview|discardPreview\(\)/);
  assert.match(voice, /Вы переключили аккаунт или переписку/);
  const stop = voice.slice(voice.indexOf('recorder.onstop ='), voice.indexOf('async sendPreview'));
  assert.doesNotMatch(stop, /this\.send\(/);
});

test('peer avatar opens the profile and profile exposes a dedicated secret-chat action', () => {
  const header = read('src/application/paint-direct-peer-header.js');
  const social = read('src/composition/social-surface.js');
  assert.match(header, /avatarNode\.onclick = openProfile/);
  assert.match(social, /startSecretChatWith\('\$\{esc\(profile\?\.id\)\}'\)/);
});

test('secret group and channel creation retain the selected mode after the modal closes', () => {
  const groups = read('src/composition/groups-surface.js');
  const channels = read('src/composition/channels-surface.js');
  assert.match(groups, /const isSecret = doc\.getElementById\('rimGroupSecret'\)\?\.checked === true/);
  assert.match(groups, /if \(isSecret\) \{/);
  assert.match(groups, /botToggle\.disabled = event\.target\.checked === true/);
  assert.match(channels, /const isSecret = doc\.getElementById\('rimChannelSecret'\)\?\.checked === true/);
  assert.match(channels, /if \(isSecret\) \{/);
});

test('group and channel RPC changes preserve the previous app version contract', () => {
  const migration = read('supabase/migrations/20261129183535_rim_iteration_190_create_rpc_compatibility.sql');
  assert.match(migration, /rim_create_group_chat_v2/);
  assert.match(migration, /rim_create_channel_v2/);
  assert.match(migration, /rim_create_group_chat\(\s*p_title text,\s*p_invited_users uuid\[\]/);
  assert.match(migration, /rim_create_channel\(\s*p_title text,\s*p_description text/);
  assert.match(migration, /security invoker/);
  assert.match(migration, /grant execute on function public\.rim_create_group_chat\(text, uuid\[\], boolean, text\) to authenticated/);
  assert.match(migration, /grant execute on function public\.rim_create_channel\(text, text, text, boolean, text\) to authenticated/);
});

test('chat information distinguishes encrypted delivery from optional identity verification', () => {
  const info = read('src/application/chat-info-controller.js');
  assert.match(info, /E2E-шифрование обязательно/);
  assert.match(info, /Проверка личности ключей — отдельная дополнительная процедура/);
  assert.match(info, /Проверить личность собеседника/);
  assert.match(info, /Проверить личности участников/);
});
