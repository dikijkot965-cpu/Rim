import test from 'node:test';
import assert from 'node:assert/strict';
import { paintDirectPeerHeader } from '../src/application/paint-direct-peer-header.js';

test('paintDirectPeerHeader skips non-direct conversations', async () => {
  const result = await paintDirectPeerHeader({
    conversation: { id: 'g1', type: 'group' },
    resolveChatHeader: async () => ({ title: 'x', peer: null })
  });
  assert.equal(result, null);
});

test('paintDirectPeerHeader paints title and online status', async () => {
  const openedProfiles = [];
  const nodes = {
    chatHeadName: { textContent: '', style: {}, attributes: {}, setAttribute(name, value) { this.attributes[name] = value; }, dataset: {}, addEventListener() {} },
    chatHeadStatus: { textContent: '' },
    chatHeadAvatar: { textContent: '', style: {}, attributes: {}, setAttribute(name, value) { this.attributes[name] = value; }, dataset: {}, addEventListener() {} }
  };
  const peer = {
    id: 'p1',
    display_name: 'Адмирал',
    last_seen_at: new Date().toISOString(),
    showOnline: true
  };
  const result = await paintDirectPeerHeader({
    conversation: { id: 'c1', type: 'direct', title: 'x', other_profile: peer },
    user: { id: 'u1' },
    repository: {},
    resolveChatHeader: async () => ({ title: 'Адмирал', peer }),
    applyPeerAvatar: async () => null,
    windowRef: { showUserProfile: profile => openedProfiles.push(profile) },
    documentRef: { getElementById: id => nodes[id] || null },
    isCurrent: () => true
  });
  assert.equal(result.title, 'Адмирал');
  assert.equal(nodes.chatHeadName.textContent, 'Адмирал');
  assert.equal(nodes.chatHeadStatus.textContent, 'В сети');
  assert.equal(nodes.chatHeadAvatar.onclick, null, 'the shell owns profile activation to prevent duplicate modal opens');
  assert.equal(nodes.chatHeadName.attributes.role, 'button');
  assert.equal(nodes.chatHeadAvatar.attributes.role, 'button');
  assert.deepEqual(openedProfiles, []);
});

test('cached peer title and presence paint before async presence refresh completes', async () => {
  let finish;
  const nodes = {
    chatHeadName: { textContent: '', style: {}, setAttribute() {}, dataset: {}, addEventListener() {} },
    chatHeadStatus: { textContent: '', hidden: false, setAttribute() {} },
    chatHeadAvatar: { textContent: '', style: {}, setAttribute() {}, dataset: {}, addEventListener() {} }
  };
  const pending = paintDirectPeerHeader({
    conversation: { id: 'c2', type: 'direct', title: 'Личная переписка', other_profile: {
      id: 'p2', display_name: 'Екатерина', username: 'kat', show_online: true, last_seen_at: new Date().toISOString()
    } },
    user: { id: 'u1' }, repository: {},
    resolveChatHeader: () => new Promise(resolve => { finish = resolve; }),
    applyPeerAvatar: async () => null,
    documentRef: { getElementById: id => nodes[id] || null },
    windowRef: {}, isCurrent: () => true
  });
  assert.equal(nodes.chatHeadName.textContent, 'Екатерина');
  assert.equal(nodes.chatHeadStatus.textContent, 'В сети');
  assert.equal(nodes.chatHeadStatus.hidden, false);
  finish({ title: 'Екатерина', peer: { id: 'p2', display_name: 'Екатерина', show_online: true, last_seen_at: new Date().toISOString() } });
  await pending;
});


test('paintDirectPeerHeader tolerates an unavailable document adapter', async () => {
  let resolved = 0;
  const result = await paintDirectPeerHeader({
    conversation: { id: 'd-no-dom', type: 'direct', other_profile: { id: 'p-no-dom', display_name: 'Cached' } },
    documentRef: null,
    resolveChatHeader: async () => { resolved += 1; return { title: 'Cached', peer: { id: 'p-no-dom', display_name: 'Cached' } }; },
    isCurrent: () => true
  });
  assert.equal(resolved, 1);
  assert.equal(result.title, 'Cached');
});

test('paintDirectPeerHeader ignores invalid and future presence timestamps', async () => {
  const status = { textContent: '', hidden: false, setAttribute() {} };
  const nodes = { chatHeadName: { textContent: '', style: {}, setAttribute() {} }, chatHeadStatus: status, chatHeadAvatar: null };
  await paintDirectPeerHeader({
    conversation: { id: 'd-invalid-presence', type: 'direct', other_profile: { id: 'p4', display_name: 'Пользователь', show_online: true, last_seen_at: 'not-a-date' } },
    documentRef: { getElementById: id => nodes[id] || null },
    resolveChatHeader: async () => ({ title: 'Пользователь', peer: { id: 'p4', display_name: 'Пользователь', show_online: true, last_seen_at: 'not-a-date' } })
  });
  assert.equal(status.textContent, '');
  assert.equal(status.hidden, true);
});
