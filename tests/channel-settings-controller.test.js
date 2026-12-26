import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ChannelSettingsController,
  renderChannelSettingsShell,
  renderChannelMembers,
  renderChannelModeration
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
  assert.match(html, /value="moderator"/);
  assert.match(html, /value="subscriber"/);
  assert.doesNotMatch(html, /value="editor"/);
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

test('member roster renders role statistics, safe searchable rows and role filters', () => {
  const html = renderChannelMembers([
    { user_id: 'owner', role: 'owner', profile: { username: 'founder', display_name: 'Founder' } },
    { user_id: 'admin-1', role: 'admin', profile: { username: 'moderator', display_name: 'Admin One' } },
    { user_id: 'moderator-1', role: 'moderator', profile: { username: 'writer', display_name: 'Moderator One' } },
    { user_id: 'user-1', role: 'subscriber', profile: { username: 'reader', display_name: 'Reader One' } }
  ], { id: 'ch1', owner_id: 'owner' });
  assert.match(html, /rim-cs-member-stats/);
  assert.match(html, /Администраторов/);
  assert.match(html, /Модераторов/);
  assert.match(html, /id="rimChannelMemberSearch"/);
  assert.match(html, /id="rimChannelMemberRoleFilter"/);
  assert.match(html, /data-role="admin"/);
  assert.match(html, /data-role="moderator"/);
  assert.match(html, /data-role="subscriber"/);
  assert.match(html, /data-search="admin one moderator admin-1 администратор"/);
  assert.match(html, /rim-cs-owner-badge/);
  assert.match(html, /data-role="owner"/);
  assert.match(html, /<b>1<\/b><span>Подписчиков<\/span>/);
  assert.doesNotMatch(html, /onclick=/);
});

test('empty member roster has an explicit empty state and no moderation controls', () => {
  const html = renderChannelMembers([], { id: 'ch1', owner_id: 'owner' });
  assert.match(html, /Пока никого нет/);
  assert.match(html, /rimChannelMemberSearch/);
  assert.doesNotMatch(html, /data-rim-cs-action="moderate"/);
});

test('settings controller binds each delegated listener once and cleans all listeners up', async () => {
  const added = new Map();
  const removed = new Map();
  const root = {
    addEventListener(type) { added.set(type, (added.get(type) || 0) + 1); },
    removeEventListener(type) { removed.set(type, (removed.get(type) || 0) + 1); },
    contains() { return true; },
    querySelector() { return null; }
  };
  const controller = new ChannelSettingsController({
    repository: { canManage: async () => Ok(true), getAncillary: async () => Ok({ groups: [], groupsError: null, members: [], moderation: [], moderationError: null, invites: [], invitesError: null }) },
    getUser: () => ({ id: 'owner' }),
    getChannel: () => ({ id: 'ch1', owner_id: 'owner', title: 'Channel', is_public: true }),
    documentRef: { querySelector: () => root, getElementById: () => null },
    windowRef: {},
    showModal: () => {},
    notify: () => {}
  });
  await controller.open();
  await controller.open();
  for (const type of ['click', 'change', 'input']) {
    assert.equal(added.get(type), 1, `expected one ${type} listener`);
  }
  controller.dispose();
  for (const type of ['click', 'change', 'input']) {
    assert.equal(removed.get(type), 1, `expected one ${type} listener cleanup`);
  }
});


test('channel settings close action closes the active modal through the shell contract', async () => {
  const handlers = new Map();
  let closeCount = 0;
  const root = {
    addEventListener(type, handler) { handlers.set(type, handler); },
    removeEventListener(type) { handlers.delete(type); },
    contains() { return true; },
    querySelector() { return null; },
    querySelectorAll() { return [] }
  };
  const channel = { id: 'ch-close', owner_id: 'owner', title: 'News', description: '', username: '', is_public: true };
  const controller = new ChannelSettingsController({
    repository: {
      canManage: async () => Ok(true),
      getAncillary: async () => Ok({ groups: [], groupsError: null, members: [], moderation: [], moderationError: null, invites: [], invitesError: null })
    },
    getUser: () => ({ id: 'owner' }),
    getChannel: () => channel,
    documentRef: { querySelector: () => root, getElementById: () => null },
    windowRef: { closeModal() { closeCount++; } },
    showModal() {},
    notify() {}
  });

  await controller.open();
  const closeButton = {
    dataset: { rimCsAction: 'close' },
    closest(selector) { return selector === '[data-rim-cs-action]' ? this : null; }
  };
  handlers.get('click')({ target: closeButton, preventDefault() {} });
  assert.equal(closeCount, 1);
  controller.dispose();
});

test('channel settings tabs expose accessible tab semantics and initial selection', () => {
  const html = renderChannelSettingsShell(
    { id: 'ch-tabs', title: 'Channel', is_public: true },
    { canManageRoles: true, canManageTelegramBridge: true }
  );
  assert.match(html, /<nav class="rim-cs-tabs" role="tablist"/);
  assert.match(html, /role="tab" class="is-active" aria-selected="true" tabindex="0" data-rim-cs-tab="general"/);
  assert.match(html, /role="tab" aria-selected="false" tabindex="-1" data-rim-cs-tab="members"/);
  assert.match(html, /data-rim-cs-tab="access"/);
  assert.match(html, /data-rim-cs-tab="moderation"/);
  assert.match(html, /data-rim-cs-tab="integrations"/);
  assert.match(html, /data-rim-cs-tab="security"/);
});


test('channel settings reject unsafe avatar schemes and preserve the fallback avatar', () => {
  const html = renderChannelSettingsShell({
    id: 'ch-unsafe-avatar',
    title: 'News',
    avatar_url: 'javascript:alert(1)',
    is_public: true
  });
  assert.ok(html.includes('<span aria-hidden="true">⚜</span>'));
  assert.doesNotMatch(html, /javascript:alert/);
  assert.doesNotMatch(html, /<img[^>]+src="javascript:/);
});

test('invalid moderation expiry dates render as no expiry instead of Invalid Date', () => {
  const html = renderChannelModeration([
    { user_id: 'user-1', action: 'mute', expires_at: 'not-a-date' }
  ], 'channel-1');
  assert.match(html, /Ограничен в комментариях/);
  assert.match(html, /без срока/);
  assert.doesNotMatch(html, /Invalid Date/);
});


test('malformed invite expiry is treated as inactive and cannot be revoked from the UI', async () => {
  const { renderChannelInvites } = await import('../src/application/channel-settings-controller.js');
  const html = renderChannelInvites([
    { id: 'bad-expiry', invite_code: 'abc', max_uses: null, uses_count: 0, expires_at: 'not-a-date', revoked: false }
  ], 'channel-1');
  assert.match(html, /Истекла или недействительна/);
  assert.doesNotMatch(html, /data-rim-cs-action="revoke-invite"/);
});


test('avatar input is reset after upload so the same file can be selected again', async () => {
  const handlers = new Map();
  const file = { name: 'avatar.png', type: 'image/png', size: 128 };
  const input = { id: 'rimChannelAvatarFile', files: [file], value: 'C:\\fakepath\\avatar.png', disabled: false };
  const root = {
    addEventListener(type, handler) { handlers.set(type, handler); },
    removeEventListener(type) { handlers.delete(type); },
    contains() { return true; },
    querySelector() { return null; },
    querySelectorAll() { return []; }
  };
  let received = null;
  const controller = new ChannelSettingsController({
    repository: {
      canManage: async () => Ok(true),
      getAncillary: async () => Ok({ groups: [], groupsError: null, members: [], moderation: [], moderationError: null, invites: [], invitesError: null })
    },
    getUser: () => ({ id: 'owner' }),
    getChannel: () => ({ id: 'avatar-retry', owner_id: 'owner', title: 'Channel', is_public: true }),
    documentRef: { querySelector: () => root, getElementById: () => input },
    windowRef: { rimChangeChannelAvatar: async value => { received = value; } },
    showModal: () => {},
    notify: () => {}
  });
  await controller.open();
  handlers.get('change')({ target: input });
  assert.equal(input.disabled, true);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(received, file);
  assert.equal(input.value, '');
  assert.equal(input.disabled, false);
  controller.dispose();
});


test('settings open discards a delayed channel lookup invalidated by navigation', async () => {
  let resolveChannel;
  let permissionChecks = 0;
  let modalOpens = 0;
  const controller = new ChannelSettingsController({
    repository: {
      client: {
        from: () => ({
          select: () => ({
            eq: () => ({
              maybeSingle: () => new Promise(resolve => { resolveChannel = resolve; })
            })
          })
        })
      },
      canManage: async () => { permissionChecks += 1; return Ok(true); },
      getAncillary: async () => Ok({ groups: [], groupsError: null, members: [], moderation: [], moderationError: null, invites: [], invitesError: null })
    },
    getUser: () => ({ id: 'owner' }),
    getChannel: () => null,
    documentRef: { querySelector: () => null, getElementById: () => null },
    windowRef: { __rimCurrentChannelId: 'stale-channel' },
    showModal: () => { modalOpens += 1; },
    notify: () => {}
  });
  const pending = controller.open();
  controller.invalidate();
  resolveChannel({ data: { id: 'stale-channel', owner_id: 'owner', title: 'Stale', is_public: true }, error: null });
  assert.equal(await pending, null);
  assert.equal(permissionChecks, 0);
  assert.equal(modalOpens, 0);
  controller.dispose();
});


test('imperial administrator can open channel settings without channel membership', async () => {
  let opened = '';
  const root = {
    addEventListener() {},
    removeEventListener() {},
    contains() { return true; },
    querySelector() { return null; },
    querySelectorAll() { return []; }
  };
  const controller = new ChannelSettingsController({
    repository: {
      canManage: async () => Ok(false),
      getAncillary: async () => Ok({ groups: [], groupsError: null, members: [], moderation: [], moderationError: null, invites: [], invitesError: null })
    },
    getUser: () => ({ id: 'imperial-admin' }),
    getChannel: () => ({ id: 'managed-channel', owner_id: 'channel-owner', title: 'Channel', is_public: true }),
    documentRef: { querySelector: () => root, getElementById: () => null },
    windowRef: { isImperator: () => true },
    showModal: html => { opened = html; },
    notify: () => {}
  });
  const result = await controller.open();
  assert.ok(result);
  assert.match(opened, /data-rim-cs-tab="access"/);
  controller.dispose();
});


test('owner settings expose Telegram Bridge integration controls', () => {
  const html = renderChannelSettingsShell(
    { id: 'ch-bridge', owner_id: 'owner', title: 'Bridge channel', is_public: true },
    { canManageRoles: true, canManageTelegramBridge: true }
  );
  assert.match(html, /data-rim-cs-tab="integrations"/);
  assert.match(html, /class="rim-cs-card rim-cs-telegram-bridge" data-rim-cs-panel="integrations" hidden/);
  assert.match(html, /id="rimTelegramBridgeSource"/);
  assert.match(html, /data-rim-cs-action="telegram-bridge-create"/);
});
