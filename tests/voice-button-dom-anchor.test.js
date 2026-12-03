import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { VoiceMessageController } from '../src/application/voice-message-controller.js';

function makeComposerDom() {
  const input = { id: 'messageInput', parentElement: null, closest: null };
  const wrapper = {
    parentNode: null,
    contains: node => node === input
  };
  const before = { parentNode: null };
  const after = { parentNode: null };
  const composer = {
    children: [before, wrapper, after],
    insertBefore(node, anchor) {
      if (anchor.parentNode !== this || !this.children.includes(anchor)) {
        throw new DOMException('anchor is not a child', 'NotFoundError');
      }
      const index = this.children.indexOf(anchor);
      this.children.splice(index, 0, node);
      node.parentNode = this;
    },
    appendChild(node) {
      this.children.push(node);
      node.parentNode = this;
      return node;
    }
  };
  before.parentNode = composer;
  wrapper.parentNode = composer;
  after.parentNode = composer;
  input.parentElement = wrapper;
  input.closest = selector => selector === '.composer' ? composer : null;
  const created = [];
  const documentRef = {
    getElementById(id) {
      return id === 'messageInput' ? input : null;
    },
    createElement(tag) {
      const node = {
        tagName: tag,
        addEventListener() {},
        setAttribute() {}
      };
      created.push(node);
      return node;
    }
  };
  return { input, wrapper, composer, documentRef, created };
}

test('voice button inserts before the direct composer child containing the nested textarea', () => {
  const dom = makeComposerDom();
  const controller = new VoiceMessageController({
    documentRef: dom.documentRef,
    getUser: () => null,
    getActiveConversation: () => null
  });
  const button = controller.ensureButton();
  assert.equal(dom.created.length, 1);
  assert.equal(dom.composer.children[1], button);
  assert.equal(button.parentNode, dom.composer);
  controller.dispose();
});

test('legacy voice fallback does not duplicate the modular mic and uses a valid direct-child anchor', async () => {
  const source = await readFile(new URL('../assets/js/core/rim-core-release.js', import.meta.url), 'utf8');
  const start = source.indexOf('function ensureVoiceButton()');
  const end = source.indexOf('async function toggleVoiceRecording()', start);
  assert.notEqual(start, -1);
  assert.ok(end > start);
  const implementation = source.slice(start, end);
  assert.match(implementation, /\$\('rimVoiceBtn'\)/);
  assert.match(implementation, /child\.contains\?\.\(input\)/);
  assert.match(implementation, /composer\.insertBefore\(button, anchor\)/);
  assert.doesNotMatch(implementation, /insertBefore\(button, input\)/);
});
