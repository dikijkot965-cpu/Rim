import test from 'node:test';
import assert from 'node:assert/strict';
import { renderChannelSettingsShell, renderChannelMembers, renderChannelModeration, renderGroupOptions, renderChannelInvites } from '../src/application/channel-settings-renderer.js';
const channel = { id: 'channel-1', owner_id: 'owner-1', title: '<script>alert(1)</script>', description: 'safe', username: 'safe_channel', is_public: true, e2e_mode: 'required' };
test('channel settings shell escapes fields and gates privileged panels', () => {
  const memberHtml = renderChannelSettingsShell(channel);
  assert.doesNotMatch(memberHtml, /<script>alert/);
  assert.match(memberHtml, /&lt;script&gt;alert/);
  assert.doesNotMatch(memberHtml, /data-rim-cs-tab="integrations"/);
  const ownerHtml = renderChannelSettingsShell(channel, { canManageRoles: true, canManageTelegramBridge: true });
  assert.match(ownerHtml, /data-rim-cs-tab="integrations"/);
  assert.match(ownerHtml, /data-rim-cs-action="set-role"/);
});
test('channel member renderer protects owner from moderation actions', () => {
  const html = renderChannelMembers([{ user_id: 'owner-1', role: 'admin', profile: { display_name: 'Owner' } }, { user_id: 'member-2', role: 'subscriber', profile: { display_name: 'Member', username: 'member' } }], channel);
  assert.match(html, /Владелец/);
  assert.match(html, /data-rim-cs-action="moderate" data-channel-id="channel-1" data-user-id="member-2"/);
  assert.doesNotMatch(html, /data-rim-cs-action="moderate" data-channel-id="channel-1" data-user-id="owner-1"/);
});
test('ancillary renderers escape identifiers and fail closed for expired invites', () => {
  assert.match(renderChannelModeration([{ action: 'ban', user_id: '<user>', expires_at: null }], 'channel-1', null), /&lt;user&gt;/);
  assert.match(renderGroupOptions([{ id: 'group-1', title: '<Group>' }], 'group-1', null), /&lt;Group&gt;/);
  const html = renderChannelInvites([{ id: 'expired', invite_code: 'OLD', expires_at: 'not-a-date', revoked: false }, { id: 'active', invite_code: 'NEW', expires_at: null, revoked: false }], 'channel-1', null);
  assert.match(html, /Истекла или недействительна/);
  assert.doesNotMatch(html, /data-invite-id="expired"/);
  assert.match(html, /data-invite-id="active"/);
});
