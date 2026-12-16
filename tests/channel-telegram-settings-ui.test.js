import test from 'node:test';
import assert from 'node:assert/strict';
import { renderChannelSettingsShell } from '../src/application/channel-settings-controller.js';

test('Telegram-style channel settings expose supported channel controls', () => {
  const html = renderChannelSettingsShell({
    id: 'channel-1',
    title: 'RIM Новости',
    description: 'Официальный канал',
    username: 'rim_news',
    is_public: true
  });
  for (const id of ['rimChTitle', 'rimChDesc', 'rimChUsername', 'rimChPublic', 'rimChGroup', 'rimChannelAvatarFile']) {
    assert.match(html, new RegExp('id="' + id + '"'));
  }
  assert.match(html, /data-rim-cs-action="save"/);
  assert.match(html, /data-rim-cs-action="create-invite"/);
  assert.match(html, /data-rim-cs-action="set-role"/);
  assert.match(html, /rimChannelSettingsMembers/);
  assert.match(html, /rimChannelSettingsModeration/);
});

test('channel role selector uses the deployed member-role values', () => {
  const html = renderChannelSettingsShell({ id: 'channel-1', title: 'RIM', is_public: true });
  assert.match(html, /value="admin"/);
  assert.match(html, /value="editor"/);
  assert.match(html, /value="subscriber"/);
  assert.doesNotMatch(html, /value="moderator"/);
  assert.doesNotMatch(html, /value="member"/);
});
