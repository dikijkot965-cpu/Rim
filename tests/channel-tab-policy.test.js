import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getChannelTabFocusIndex,
  getChannelTabs,
  isChannelTabAvailable,
  normalizeChannelTab,
  renderChannelTabs
} from '../src/application/channel-tab-policy.js';

test('public members receive only public channel tabs', () => {
  assert.deepEqual(getChannelTabs().map(tab => tab.key), ['posts', 'media', 'links', 'about']);
  for (const key of ['stats', 'management', 'members', 'admins', 'requests', 'scheduled', 'audit']) {
    assert.equal(isChannelTabAvailable(key), false);
  }
});

test('channel managers receive management tabs', () => {
  assert.deepEqual(getChannelTabs({ manager: true }).map(tab => tab.key), [
    'posts', 'media', 'links', 'about', 'stats', 'management', 'members', 'admins', 'requests', 'scheduled', 'audit'
  ]);
  assert.equal(isChannelTabAvailable('stats', { manager: true }), true);
  assert.equal(isChannelTabAvailable('stats'), false);
  assert.equal(isChannelTabAvailable('management', { manager: true }), true);
  assert.equal(isChannelTabAvailable('management'), false);
  assert.equal(isChannelTabAvailable('scheduled', { manager: true }), true);
  assert.equal(isChannelTabAvailable('audit', { manager: true }), true);
});

test('invalid and unauthorized tabs fail closed to posts', () => {
  assert.equal(normalizeChannelTab('unknown'), 'posts');
  assert.equal(normalizeChannelTab('admins'), 'posts');
  assert.equal(normalizeChannelTab('admins', { manager: true }), 'admins');
  assert.equal(isChannelTabAvailable(null, { manager: true }), false);
});

test('tab renderer exposes an accessible tablist and one selected tab', () => {
  const html = renderChannelTabs({ activeTab: 'media', manager: true });
  assert.match(html, /role="tablist"/);
  assert.match(html, /data-tab="media" aria-selected="true" aria-controls="rimChannelTabPanel" tabindex="0"/);
  assert.equal((html.match(/aria-selected="true"/g) || []).length, 1);
  assert.equal((html.match(/role="tab"/g) || []).length, 11);
});

test('tab renderer falls back to the public posts tab for unauthorized state', () => {
  const html = renderChannelTabs({ activeTab: 'requests', manager: false });
  assert.match(html, /data-tab="posts" aria-selected="true"/);
  assert.doesNotMatch(html, /data-tab="requests"/);
});

test('arrow navigation wraps and Home/End jump to boundaries', () => {
  assert.equal(getChannelTabFocusIndex(0, 'ArrowLeft', 4), 3);
  assert.equal(getChannelTabFocusIndex(3, 'ArrowRight', 4), 0);
  assert.equal(getChannelTabFocusIndex(2, 'ArrowRight', 4), 3);
  assert.equal(getChannelTabFocusIndex(2, 'Home', 4), 0);
  assert.equal(getChannelTabFocusIndex(1, 'End', 4), 3);
  assert.equal(getChannelTabFocusIndex(1, 'Enter', 4), null);
  assert.equal(getChannelTabFocusIndex(-1, 'ArrowRight', 4), null);
  assert.equal(getChannelTabFocusIndex(0, 'ArrowRight', 0), null);
});
