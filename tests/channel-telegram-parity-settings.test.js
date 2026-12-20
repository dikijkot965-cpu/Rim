import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { renderChannelSettingsShell } from '../src/application/channel-settings-controller.js';
import { renderChannelPublicationList } from '../src/application/channel-publication-renderer.js';
import { ChannelCommandService } from '../src/application/channel-command-service.js';

test('channel settings expose Telegram-style publication controls only to managers', async () => {
  const manager = renderChannelSettingsShell({ id: 'c1', title: 'RIM' }, { canManageRoles: true });
  assert.match(manager, /data-rim-cs-tab="publication"/);
  assert.match(manager, /id="rimChProtectContent"/);
  assert.match(manager, /id="rimChAuthorSignatures" type="checkbox" checked/);
  assert.match(manager, /id="rimChReactionMode"/);
  assert.match(manager, /id="rimChAllowedReactions"/);
  assert.match(manager, /data-rim-cs-action="save-publication"/);
  const css = await readFile(new URL('../assets/css/rim-channel-telegram.css', import.meta.url), 'utf8');
  assert.match(css, /\.rim-cs-publication-card/);
  const admin = renderChannelSettingsShell({ id: 'c1', title: 'RIM' }, { canManagePublicationSettings: true });
  assert.match(admin, /data-rim-cs-tab="publication"/);
  assert.doesNotMatch(admin, /data-rim-cs-tab="access"/);
  const subscriber = renderChannelSettingsShell({ id: 'c1', title: 'RIM' });
  assert.doesNotMatch(subscriber, /rimChProtectContent/);
  assert.doesNotMatch(subscriber, /save-publication/);
});

test('protected channel publications hide built-in copy and forwarding actions', () => {
  const html = renderChannelPublicationList({
    posts: [{ id: 'p1', author_id: 'a1', body: 'Hello', created_at: '2026-12-20T10:00:00Z' }],
    channel: { id: 'c1', title: 'RIM', is_public: true, telegram_settings: { protect_content: true, reaction_mode: 'all', allowed_reactions: ['👍'] } },
    manager: false,
    joined: true
  });
  assert.doesNotMatch(html, /data-rim-cf-action="copy-post"/);
  assert.doesNotMatch(html, /data-rim-cf-action="forward-post"/);
  assert.match(html, /Пересылка и копирование отключены владельцем канала/);
});

test('channel reaction modes are reflected in the publication renderer', () => {
  const base = { posts: [{ id: 'p1', author_id: 'a1', body: 'Hello', created_at: '2026-12-20T10:00:00Z' }], manager: false, joined: true };
  const none = renderChannelPublicationList({ ...base, channel: { id: 'c1', title: 'RIM', telegram_settings: { reaction_mode: 'none' } } });
  assert.doesNotMatch(none, /data-rim-cf-action="react"/);
  const limited = renderChannelPublicationList({ ...base, channel: { id: 'c1', title: 'RIM', telegram_settings: { reaction_mode: 'limited', allowed_reactions: ['🔥'] } } });
  assert.match(limited, /data-emoji="🔥"/);
  assert.doesNotMatch(limited, /data-emoji="👍"/);
});

test('full reaction picker respects a limited channel reaction policy', async () => {
  const source = await readFile(new URL('../src/application/channel-feed-controller.js', import.meta.url), 'utf8');
  assert.match(source, /reactionSettings\.reaction_mode === 'limited'/);
  assert.match(source, /const reactionChoices = reactionSettings\.reaction_mode === 'limited'/);
  assert.match(source, /grid\.innerHTML = reactionChoices\.map/);
});

test('channel command validates reaction settings and persists through the privileged RPC', async () => {
  const calls = [];
  const reloads = [];
  const service = new ChannelCommandService({
    client: { rpc: async (name, args) => { calls.push({ name, args }); return { data: { protect_content: true, reaction_mode: 'limited', allowed_reactions: ['🔥'] }, error: null }; } },
    getUser: () => ({ id: 'owner' }),
    getChannel: () => ({ id: 'c1', owner_id: 'owner' }),
    setChannel: () => {},
    reloadChannel: async id => { reloads.push(id); },
    reopenSettings: async () => {}
  });
  const invalid = await service.saveTelegramSettings({ reactionMode: 'limited', allowedReactions: [] });
  assert.equal(invalid.ok, false);
  assert.equal(calls.length, 0);
  const result = await service.saveTelegramSettings({ protectContent: true, reactionMode: 'limited', allowedReactions: ['🔥', '🔥'] });
  assert.equal(result.ok, true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].name, 'rim_channel_update_telegram_settings');
  assert.deepEqual(calls[0].args.p_allowed_reactions, ['🔥']);
  assert.equal(calls[0].args.p_protect_content, true);
  assert.deepEqual(reloads, ['c1']);
});

test('database migration secures settings writes and enforces reaction restrictions server-side', async () => {
  const sql = await readFile(new URL('../supabase/migrations/20261220153000_rim_telegram_channel_publication_controls.sql', import.meta.url), 'utf8');
  assert.match(sql, /create table if not exists public\.channel_telegram_settings/);
  assert.match(sql, /rim_channel_update_telegram_settings/);
  assert.match(sql, /p_show_author_signatures boolean default true/);
  assert.match(sql, /coalesce\(p_show_author_signatures,true\)/);
  assert.match(sql, /channel_admin_permission_required/);
  assert.match(sql, /rim_guard_channel_reaction_settings/);
  assert.match(sql, /before insert or update of emoji,post_id on public\.channel_reactions/);
  assert.match(sql, /revoke all on public\.channel_telegram_settings from anon, authenticated/);
});
