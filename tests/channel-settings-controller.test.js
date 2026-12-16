import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ChannelSettingsController,
  renderChannelSettingsShell,
  renderChannelMembers
} from '../src/application/channel-settings-controller.js';
import { Ok, Err } from '../src/core/result.js';

test('settings shell escapes values and uses data actions', () => {
  const html = renderChannelSettingsShell({
    id: 'ch1',
    title: 'News <x>',
    description: 'd',
    username: 'news',
    is_public: true
  });
  assert.match(html, /News &lt;x&gt;/);
  assert.match(html, /data-rim-cs-action="save"/);
  assert.doesNotMatch(html, /onclick="rimSaveChannelSettings/);
});

test('member rows hide moderation for owner', () => {
  const html = renderChannelMembers([
    { user_id: 'owner', role: 'owner', profile: { username: 'tsar', display_name: 'Tsar' } },
    { user_id: 'u2', role: 'member', profile: { username: 'm', display_name: 'Member' } }
  ], { id: 'ch1', owner_id: 'owner' });
  assert.doesNotMatch(html, /data-user-id="owner"/);
  assert.match(html, /data-mod-action="mute"/);
});

test('controller opens for managers and hydrates ancillary panels', async () => {
  const shown = [];
  const groupSelect = { innerHTML: '', disabled: true };
  const membersPanel = { innerHTML: '' };
  const moderationPanel = { innerHTML: '' };
  const invitePanel = { innerHTML: '' };
  const root = {
    querySelector(sel) {
      if (sel === '#rimChGroup') return groupSelect;
      if (sel === '#rimChannelSettingsMembers') return membersPanel;
      if (sel === '#rimChannelSettingsModeration') return moderationPanel;
      if (sel === '#rimChannelSettingsInvites') return invitePanel;
      return null;
    },
    addEventListener() {},
    removeEventListener() {},
    contains() { return true; }
  };
  const documentRef = {
    querySelector() { return root; },
    getElementById() { return null; }
  };
  const repository = {
    canManage: async () => Ok(true),
    getAncillary: async () => Ok({
      groups: [{ id: 'g1', title: 'G' }],
      groupsError: null,
      members: [{ user_id: 'u2', role: 'member', profile: { username: 'm', display_name: 'M' } }],
      moderation: [],
      moderationError: null,
      invites: [{ id: 'i1', invite_code: 'abc123', max_uses: 5, uses_count: 1, expires_at: null, revoked: false }],
      invitesError: null
    })
  };
  const controller = new ChannelSettingsController({
    repository,
    getUser: () => ({ id: 'owner' }),
    getChannel: () => ({ id: 'ch1', owner_id: 'owner', title: 'Ch', description: '', username: '', is_public: true }),
    documentRef,
    windowRef: {},
    showModal: html => shown.push(html),
    notify: () => {}
  });
  const result = await controller.open();
  assert.ok(result);
  assert.equal(shown.length, 1);
  assert.equal(root.querySelector('#rimChGroup').disabled, false);
  assert.match(invitePanel.innerHTML, /abc123/);
  assert.match(shown[0], /data-rim-cs-action="set-role"/);
  controller.dispose();
});

test('controller rejects non-managers', async () => {
  const messages = [];
  const controller = new ChannelSettingsController({
    repository: { canManage: async () => Ok(false) },
    getUser: () => ({ id: 'u1' }),
    getChannel: () => ({ id: 'ch1', owner_id: 'owner' }),
    documentRef: { querySelector() { return null; }, getElementById() { return null; } },
    windowRef: {},
    showModal: () => {},
    notify: m => messages.push(m)
  });
  const result = await controller.open();
  assert.equal(result, null);
  assert.match(messages.join(' '), /администраторам/);
});

test('settings shell allows the complete 32-character channel handle', () => {
  const html = renderChannelSettingsShell({ id: 'ch1', title: 'News', username: 'a'.repeat(32), is_public: true }, { canManageRoles: true });
  assert.match(html, /id="rimChUsername" class="field" maxlength="32"/);
});


test('Telegram-style settings expose supported channel controls without fake toggles', () => {
  const html = renderChannelSettingsShell({
    id: 'ch-settings',
    title: 'RIM News',
    description: 'Official updates',
    username: 'rim_news',
    is_public: false,
    e2e_mode: 'required'
  }, { canManageRoles: true });
  assert.match(html, /rim-cs-telegram/);
  assert.match(html, /id="rimChTitle"/);
  assert.match(html, /id="rimChDesc"/);
  assert.match(html, /id="rimChUsername"/);
  assert.match(html, /name="rimChPublic" value="true"/);
  assert.match(html, /name="rimChPublic" value="false" checked/);
  assert.match(html, /id="rimChGroup"/);
  assert.match(html, /data-rim-cs-action="create-invite"/);
  assert.match(html, /data-rim-cs-action="set-role"/);
  assert.match(html, /value="editor"/);
  assert.match(html, /value="subscriber"/);
  assert.doesNotMatch(html, /value="moderator"/);
  assert.doesNotMatch(html, /value="member"/);
  assert.match(html, /id="rimChannelSettingsMembers"/);
  assert.match(html, /id="rimChannelSettingsModeration"/);
  assert.match(html, /Сквозное шифрование<\/span><b>Включено/);
  assert.match(html, /data-rim-cs-action="save"/);
  assert.doesNotMatch(html, /onclick=/);
});

test('channel settings hide invite and role mutations from non-owners', () => {
  const html = renderChannelSettingsShell({ id: 'ch1', owner_id: 'owner', title: 'News', is_public: false });
  assert.doesNotMatch(html, /data-rim-cs-action="create-invite"/);
  assert.doesNotMatch(html, /data-rim-cs-action="set-role"/);
  assert.doesNotMatch(html, /rimChannelSettingsInvites/);
});

test('invite rows escape codes and expose copy/revoke actions only for active links', async () => {
  const { renderChannelInvites } = await import('../src/application/channel-settings-controller.js');
  const html = renderChannelInvites([
    { id: 'i1', invite_code: '<unsafe>', max_uses: 5, uses_count: 2, expires_at: null, revoked: false },
    { id: 'i2', invite_code: 'old', max_uses: null, uses_count: 1, expires_at: null, revoked: true }
  ], 'ch1');
  assert.match(html, /&lt;unsafe&gt;/);
  assert.match(html, /data-rim-cs-action="copy-invite"/);
  assert.match(html, /data-rim-cs-action="revoke-invite"/);
  assert.equal((html.match(/data-rim-cs-action="revoke-invite"/g) || []).length, 1);
});