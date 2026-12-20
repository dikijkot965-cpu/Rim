import test from 'node:test';
import assert from 'node:assert/strict';
import { getChannelTabs, isChannelTabAvailable, normalizeChannelTab } from '../src/application/channel-tab-policy.js';

test('channel audit tab is manager-only and fails closed for subscribers', () => {
  assert.equal(isChannelTabAvailable('audit'), false);
  assert.equal(normalizeChannelTab('audit'), 'posts');
  assert.equal(isChannelTabAvailable('audit', { manager: true }), true);
  assert.ok(getChannelTabs({ manager: true }).some(tab => tab.key === 'audit'));
});

test('channel audit implementation is append-only and scoped to channel managers', async () => {
  const { readFile } = await import('node:fs/promises');
  const [migration, repository, controller] = await Promise.all([
    readFile(new URL('../supabase/migrations/20261220070647_rim_channel_admin_action_log.sql', import.meta.url), 'utf8'),
    readFile(new URL('../src/infrastructure/supabase/channel-feed-repository.js', import.meta.url), 'utf8'),
    readFile(new URL('../src/application/channel-feed-controller.js', import.meta.url), 'utf8')
  ]);
  assert.match(migration, /using \(public\.app_can_manage_channel\(channel_id\)\)/);
  assert.match(migration, /actor_id = \(select auth\.uid\(\)\) and public\.app_can_manage_channel\(channel_id\)/);
  assert.match(migration, /revoke update, delete, truncate/);
  assert.match(repository, /async getAdminActionLog\(channelId/);
  assert.match(repository, /async logAdminAction\(channelId, actorId/);
  for (const action of ['post.pin', 'post.unpin', 'join_request.', 'scheduled_post.cancel', 'scheduled_post.publish_now', 'post.edit', 'post.delete']) {
    assert.ok(controller.includes(action), 'missing audit action: ' + action);
  }
  assert.match(controller, /async #ensureAdminActionLog\(/);
});
