import test from 'node:test';
import assert from 'node:assert/strict';
import { getChannelTabs, isChannelTabAvailable, normalizeChannelTab } from '../src/application/channel-tab-policy.js';

test('channel audit tab is manager-only and fails closed for subscribers', () => {
  assert.equal(isChannelTabAvailable('audit'), false);
  assert.equal(normalizeChannelTab('audit'), 'posts');
  assert.equal(isChannelTabAvailable('audit', { manager: true }), true);
  assert.ok(getChannelTabs({ manager: true }).some(tab => tab.key === 'audit'));
});
