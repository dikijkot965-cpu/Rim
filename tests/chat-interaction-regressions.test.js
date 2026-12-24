import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { PeerAvatarService } from '../src/application/peer-avatar-service.js';
import { paintDirectPeerHeader } from '../src/application/paint-direct-peer-header.js';
import { ConversationShellController } from '../src/application/conversation-shell-controller.js';
import { MESSAGE_SHEET_TOUCH_OPEN_DELAY_MS } from '../src/application/message-list-renderer.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

test('partial peer lookup preserves the last known secret-chat avatar', async () => {
  const existingImage = { src: 'https://cdn.example/known.png' };
  let replacements = 0;
  const node = {
    isConnected: true,
    dataset: { rimAvatarPeerId: 'peer-1' },
    querySelector: selector => selector === 'img' ? existingImage : null,
    replaceChildren() { replacements += 1; },
    textContent: ''
  };
  const service = new PeerAvatarService({ storage: { from: () => ({}) } });
  service.urlFor = async () => null;
  await service.apply(node, { id: 'peer-1' }, 'П', 0);
  assert.equal(replacements, 0);
  assert.equal(node.querySelector('img'), existingImage);
});

test('same in-flight avatar signature does not invalidate its first image request', async () => {
  const previousDocument = globalThis.document;
  let image;
  let resolveUrl;
  globalThis.document = { createElement: () => (image = { style: {}, complete: false }) };
  try {
    const service = new PeerAvatarService({ storage: { from: () => ({}) } });
    service.urlFor = () => new Promise(resolve => { resolveUrl = resolve; });
    const node = { isConnected: true, dataset: {}, querySelector: () => null, replaceChildren(...children) { this.children = children; } };
    const peer = { id: 'peer-2', avatar_url: 'https://cdn.example/a.png' };
    const first = service.apply(node, peer, 'А', 0);
    await Promise.resolve();
    await service.apply(node, peer, 'А', 0);
    assert.equal(node.dataset.rimAvatarRequest, '1');
    resolveUrl('https://cdn.example/a.png');
    await first;
    image.onload();
    assert.equal(node.children[0], image);
  } finally { globalThis.document = previousDocument; }
});

test('partial resolved header projection does not trigger a second secret avatar paint', async () => {
  const calls = [];
  const cachedPeer = { id: 'peer-secret', display_name: 'Защищённый собеседник', avatar_path: 'avatars/peer-secret.png' };
  const nodes = {
    chatHeadName: { textContent: '', style: {}, setAttribute() {} },
    chatHeadStatus: { textContent: '', hidden: false, setAttribute() {} },
    chatHeadAvatar: { textContent: '', style: {}, setAttribute() {}, dataset: {} }
  };
  await paintDirectPeerHeader({
    conversation: { id: 'secret-conversation', type: 'direct', is_secret: true, e2e_mode: 'required', other_profile: cachedPeer },
    user: { id: 'owner' }, repository: {},
    resolveChatHeader: async () => ({ title: 'Защищённый собеседник', peer: { id: 'peer-secret', display_name: 'Защищённый собеседник', show_online: false } }),
    applyPeerAvatar: async (...args) => { calls.push(args); },
    documentRef: { getElementById: id => nodes[id] || null },
    windowRef: {}, isCurrent: () => true
  });
  assert.equal(calls.length, 1);
  assert.equal(calls[0][1], cachedPeer);
});

test('touch message menu is deferred beyond the synthesized click dispatch', () => {
  assert.equal(MESSAGE_SHEET_TOUCH_OPEN_DELAY_MS, 50);
  const source = readFileSync(join(root, 'src/application/message-list-renderer.js'), 'utf8');
  const start = source.indexOf('#onPointerUp(event)');
  const pointerUp = source.slice(start, source.indexOf('#clearPointerGesture()', start));
  assert.match(pointerUp, /this\.pendingSheetTimer\s*=\s*setTimeout/);
  assert.match(pointerUp, /MESSAGE_SHEET_TOUCH_OPEN_DELAY_MS/);
  assert.ok(pointerUp.indexOf('this.pendingSheetTimer = setTimeout') < pointerUp.indexOf('this.#openMessageSheet(start.id, msg)'));
});

test('mobile chat composer occupies a separate final grid row', () => {
  const css = readFileSync(join(root, 'assets/css/rim.css'), 'utf8');
  assert.match(css, /#chatWindow\.open,[\s\S]*?grid-template-rows:\s*auto minmax\(0,1fr\) max-content!important/);
  assert.match(css, /#chatWindow>#messages\s*\{[\s\S]*?grid-row:\s*2!important[\s\S]*?min-height:\s*0!important[\s\S]*?overflow-y:\s*auto!important/);
  assert.match(css, /#chatWindow>#composerArea\s*\{[\s\S]*?grid-row:\s*3!important[\s\S]*?position:\s*relative!important/);
});


test('reopening the same secret conversation preserves its already painted header avatar', () => {
  const image = { src: 'https://cdn.example/secret-peer.png' };
  let clears = 0;
  const avatar = {
    dataset: { rimAvatarScope: 'direct:secret-conversation', rimAvatarPeerId: 'peer-secret', rimAvatarAppliedSignature: 'peer-secret:avatars/p.png:' },
    style: {},
    querySelector: selector => selector === 'img' ? image : null,
    replaceChildren() { clears += 1; },
    setAttribute() {}
  };
  const nodes = {
    chatHeadName: { textContent: '', style: {}, setAttribute() {} },
    chatHeadStatus: { textContent: '', hidden: false, setAttribute() {} },
    chatHeadAvatar: avatar
  };
  const controller = new ConversationShellController({
    documentRef: { getElementById: id => nodes[id] || null, querySelector: () => null },
    windowRef: {}
  });
  controller.paintProvisionalHeader({
    id: 'secret-conversation', type: 'direct', is_secret: true, e2e_mode: 'required',
    other_profile: { id: 'peer-secret', display_name: 'Защищённый собеседник' }
  });
  assert.equal(clears, 0);
  assert.equal(avatar.querySelector('img'), image);
  assert.equal(avatar.dataset.rimAvatarScope, 'direct:secret-conversation');
  controller.dispose();
});
