import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveChatHeader } from '../src/application/resolve-chat-header.js';

test('group headers do not query direct-peer repositories', async () => {
  let calls = 0;
  const result = await resolveChatHeader({ conversation: { id: 'g1', type: 'group', title: 'Группа' }, repository: { getDirectPeer: async () => { calls++; return { ok: true, value: null }; } } });
  assert.equal(result.title, 'Группа'); assert.equal(result.peer, null); assert.equal(calls, 0);
});
test('presence refresh merges into cached peer rather than dropping cached avatar data', async () => {
  const cached = { id: 'p1', display_name: 'Пётр', avatar_path: 'p1/avatar.webp' };
  const result = await resolveChatHeader({ conversation: { id: 'd1', type: 'direct', other_profile: cached }, user: { id: 'u1' }, repository: { getPeerPresence: async () => ({ ok: true, value: { show_online: true } }) } });
  assert.equal(result.title, 'Пётр'); assert.equal(result.peer.avatar_path, 'p1/avatar.webp'); assert.equal(result.peer.show_online, true);
});
test('failed authoritative refresh preserves cached identity and logs the failure', async () => {
  const warnings = []; const cached = { id: 'p2', display_name: 'Анна' };
  const result = await resolveChatHeader({ conversation: { id: 'd2', type: 'direct', other_profile: cached }, repository: { getPeerPresence: async () => ({ ok: false, error: { message: 'offline' } }) }, logger: { warn: event => warnings.push(event) } });
  assert.equal(result.peer, cached); assert.equal(result.title, 'Анна'); assert.deepEqual(warnings, ['chat.peer.presence.failed']);
});
test('missing repository safely falls back to cached title', async () => {
  const result = await resolveChatHeader({ conversation: { id: 'd3', type: 'direct', title: 'Cached title' } });
  assert.equal(result.title, 'Cached title'); assert.equal(result.peer, null);
});
test('thrown repository failures do not erase cached peer identity', async () => {
  const warnings = []; const cached = { id: 'p3', username: 'cached_user' };
  const result = await resolveChatHeader({ conversation: { id: 'd4', type: 'direct', other_profile: cached }, repository: { getPeerPresence: async () => { throw new Error('offline'); } }, logger: { warn: event => warnings.push(event) } });
  assert.equal(result.peer, cached); assert.equal(result.title, 'cached_user'); assert.deepEqual(warnings, ['chat.peer.resolve.exception']);
});
