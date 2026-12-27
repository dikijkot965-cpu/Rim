import test from 'node:test';
import assert from 'node:assert/strict';
import { ChannelDirectoryController, renderChannelDirectoryRows } from '../src/application/channel-directory-controller.js';

function makeElement(id = '') {
  const listeners = new Map();
  return {
    id, value: '', className: '', innerHTML: '', dataset: {}, children: [], parentNode: null,
    addEventListener(type, handler) { listeners.set(type, handler); },
    removeEventListener(type, handler) { if (listeners.get(type) === handler) listeners.delete(type); },
    dispatch(type, event) { return listeners.get(type)?.(event); },
    contains(node) { return node === this || this.children.includes(node); },
    insertBefore(node) { node.parentNode = this; this.children.push(node); },
    append(node) { node.parentNode = this; this.children.push(node); }
  };
}

function makeDocument() {
  const section = makeElement('channelsSection');
  const list = makeElement('channelList');
  const nodes = new Map([['channelsSection', section], ['channelList', list]]);
  section.insertBefore = node => { node.parentNode = section; section.children.push(node); nodes.set(node.id, node); };
  return {
    section, list, nodes,
    getElementById(id) { return nodes.get(id) || null; },
    createElement() { return makeElement(); }
  };
}

test('private channels without membership do not advertise open actions or keyboard focus', () => {
  const html = renderChannelDirectoryRows([{ id: 'private-1', title: 'Закрытый', is_public: false }], []);
  const row = html.match(/<article[\s\S]*?<\/article>/)?.[0] || '';
  assert.match(row, /aria-disabled="true"/);
  assert.doesNotMatch(row, /data-rim-channel-action="open"/);
  assert.doesNotMatch(row, /tabindex="0"/);
  assert.match(row, /По приглашению/);
});

test('public channels remain discoverable and subscribed IDs are normalized to strings', () => {
  const html = renderChannelDirectoryRows([{ id: 7, title: 'Публичный', is_public: true }], new Set([7]), 'subscribed');
  assert.match(html, /data-rim-channel-action="open" data-channel-id="7"/);
  assert.match(html, /✓ Подписка/);
});

test('channel avatars accept only safe media URLs', () => {
  const unsafe = renderChannelDirectoryRows([{ id: 'bad', title: 'Bad', is_public: true, avatar_url: 'javascript:alert(1)' }], []);
  const safe = renderChannelDirectoryRows([{ id: 'good', title: 'Good', is_public: true, avatar_url: 'https://cdn.example.test/avatar.png' }], []);
  assert.doesNotMatch(unsafe, /src="javascript:/i);
  assert.match(safe, /src="https:\/\/cdn\.example\.test\/avatar\.png"/);
});

test('filter control listeners are removed on dispose and rebound when a controller is recreated', async () => {
  const doc = makeDocument();
  const repository = { async getDirectory() { return { ok: true, value: { channels: [], subscribedChannelIds: [] } }; } };
  const first = new ChannelDirectoryController({ repository, getUser: () => ({ id: 'user-1' }), documentRef: doc, windowRef: {} });
  await first.load();
  const search = doc.nodes.get('rimChannelSearch');
  search.dispatch('input', { target: { value: 'first' } });
  assert.equal(first.query, 'first');
  first.dispose();
  search.dispatch('input', { target: { value: 'after-dispose' } });
  assert.equal(first.query, 'first');

  const second = new ChannelDirectoryController({ repository, getUser: () => ({ id: 'user-1' }), documentRef: doc, windowRef: {} });
  await second.load();
  search.dispatch('input', { target: { value: 'second' } });
  assert.equal(second.query, 'second');
  second.dispose();
});

test('channel surface lifecycle disposes the controller and clears only its own globals', () => {
  const fs = require('node:fs');
  const source = fs.readFileSync(new URL('../src/composition/channels-surface.js', import.meta.url), 'utf8');
  assert.match(source, /channelDirectory\.dispose\(\)/);
  assert.match(source, /win\.loadChannels === loadChannels/);
  assert.match(source, /win\.rimFilterChannels === filterChannels/);
});
