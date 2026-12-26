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
  assert.doesNotMatch(html, /updateChannelFeedChipVisibility|rimUpdateChannelFeedChipVisibility/);
  const open = read('src/composition/conversation-open-surface.js');
  assert.doesNotMatch(open, /rimUpdateChannelFeedChipVisibility/);
});

test('one shared community create action is delegated from the persistent modal root', () => {
  const community = read('src/composition/community-creation-surface.js');
  assert.match(community, /modalRoot\?\.addEventListener\?\.\('click', onClick\)/);
  assert.match(community, /data-rim-community-submit/);
  assert.doesNotMatch(community, /data-rim-(?:group|channel)-create-submit/);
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

test('peer avatar delegates profile activation to the chat shell and profile exposes secret-chat action', () => {
  const header = read('src/application/paint-direct-peer-header.js');
  const shell = read('src/application/conversation-shell-controller.ts');
  const social = read('src/composition/social-surface.js');
  assert.match(header, /avatarNode\.onclick = null/);
  assert.match(header, /titleNode\.onclick = null/);
  assert.match(header, /titleNode\.setAttribute\(["']role["'], canOpenProfile \? ["']button["'] : ["']heading["']\)/);
  assert.match(header, /avatarNode\.setAttribute\(["']role["'], canOpenProfile \? ["']button["'] : ["']img["']\)/);
  assert.match(shell, /headerClickHandler = event =>/);
  assert.match(shell, /openUserProfile/);
  assert.match(social, /startSecretChatWith\('\$\{esc\(profile\?\.id\)\}'\)/);
});

test('shared community creation maps secret mode to E2E-required domain commands', () => {
  const surface = read('src/composition/community-creation-surface.js');
  const service = read('src/application/community-creation-service.js');
  assert.match(surface, /value="secret">Секретный · E2E/);
  assert.match(service, /isSecret: visibility === 'secret'/);
  assert.doesNotMatch(surface, /rimGroupSecret|rimChannelSecret/);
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
  assert.match(info, /Дополнительная проверка связи устройств не требуется для отправки первого сообщения/);
  assert.match(info, /Проверить защищённую связь/);
  assert.match(info, /Проверить защищённую связь участников/);
});
