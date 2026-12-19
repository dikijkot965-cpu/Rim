import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { renderChannelSettingsShell } from '../src/application/channel-settings-controller.js';

const channel = { id: 'c1', owner_id: 'owner', title: 'News', is_public: true };

test('channel settings are split into focused tabs and include an explicit close action', () => {
  const html = renderChannelSettingsShell(channel, { canManageRoles: true, canManageTelegramBridge: true });
  for (const tab of ['general','members','access','moderation','integrations','security']) assert.match(html, new RegExp('data-rim-cs-tab="' + tab + '"'));
  assert.match(html, /data-rim-cs-action="close"/);
  assert.match(html, /data-rim-cs-panel="access" hidden/);
  assert.match(html, /data-rim-cs-panel="members" hidden/);
  assert.match(html, /data-rim-cs-panel="security" hidden/);
});

test('channel settings do not advertise owner-only tabs to ordinary channel moderators', () => {
  const html = renderChannelSettingsShell(channel, { canManageRoles: false, canManageTelegramBridge: false });
  assert.doesNotMatch(html, /data-rim-cs-tab="access"/);
  assert.doesNotMatch(html, /data-rim-cs-tab="integrations"/);
});

test('channel tab clicks and close action are delegated by the controller', async () => {
  const source = await readFile(new URL('../src/application/channel-settings-controller.js', import.meta.url), 'utf8');
  assert.match(source, /closest\?\.\('\[data-rim-cs-tab\]'\)/);
  assert.match(source, /case 'close':[\s\S]*closeModal/);
});
