import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { bindMessageCommandsSurface } from '../src/composition/message-commands-surface.js';

function eventTarget() {
  const listeners = new Map();
  return {
    listeners,
    addEventListener(type, handler) {
      const current = listeners.get(type) || new Set();
      current.add(handler);
      listeners.set(type, current);
    },
    removeEventListener(type, handler) {
      listeners.get(type)?.delete(handler);
    }
  };
}

test('message command surface restores all global routes and outbox ownership', () => {
  const keys = [
    'rimGetConversations',
    'rimSendTextToConversation',
    '__rimMessageOutbox',
    '__RIM_MESSAGE_OUTBOX_OWNED',
    '__rimE2EMessageOutbox',
    'rimFlushOutbox',
    'sendMessage',
    'sendSticker',
    'sendImage',
    'editMessage',
    'deleteMessage',
    'reactToMessage',
    'setReply',
    'cancelReply',
    'rimOpenMessageActions',
    'rimCopyMessage',
    'rimForwardChoose',
    'rimDoForward',
    'rimForwardMessage'
  ];
  const previous = Object.fromEntries(keys.map(key => [key, key === '__RIM_MESSAGE_OUTBOX_OWNED' ? false : () => key]));
  const windowRef = { ...previous, ...eventTarget() };
  const documentRef = { ...eventTarget(), getElementById: () => null };
  const disposers = [];
  bindMessageCommandsSurface({
    messageRepository: {},
    storage: null,
    getUser: () => null,
    getConversation: () => null,
    getConversations: () => [],
    getReplyTarget: () => null,
    getMessages: () => [],
    setMessages() {},
    client: null,
    documentRef,
    windowRef,
    lifecycle: { add(dispose) { disposers.push(dispose); } }
  });

  for (const key of keys) assert.notEqual(windowRef[key], previous[key], key);
  assert.equal(windowRef.listeners.get('online')?.size, 2);
  assert.equal(documentRef.listeners.get('click')?.size, 1);

  const newerForward = () => 'newer-forward';
  windowRef.rimForwardMessage = newerForward;
  for (const dispose of disposers.reverse()) dispose();

  for (const [key, handler] of Object.entries(previous)) {
    assert.equal(windowRef[key], key === 'rimForwardMessage' ? newerForward : handler, key);
  }
  assert.equal(windowRef.listeners.get('online')?.size, 0);
  assert.equal(documentRef.listeners.get('click')?.size, 0);
});

test('message command route registrations are lifecycle-owned rather than direct window writes', () => {
  const source = readFileSync(new URL('../src/composition/message-commands-surface.js', import.meta.url), 'utf8');
  for (const route of [
    'rimGetConversations',
    'rimSendTextToConversation',
    'rimFlushOutbox',
    'sendMessage',
    'sendSticker',
    'sendImage',
    'editMessage',
    'deleteMessage',
    'reactToMessage',
    'setReply',
    'cancelReply',
    'rimOpenMessageActions',
    'rimCopyMessage',
    'rimForwardChoose',
    'rimDoForward',
    'rimForwardMessage'
  ]) {
    assert.match(source, new RegExp(`bindGlobal\\(['"]${route}['"]`), route);
  }
  assert.doesNotMatch(source, /win\\.(?:rimGetConversations|rimSendTextToConversation|rimFlushOutbox|sendMessage|sendSticker|sendImage|editMessage|deleteMessage|reactToMessage|setReply|cancelReply|rimOpenMessageActions|rimCopyMessage|rimForwardChoose|rimDoForward|rimForwardMessage)\\s*=/);
});
