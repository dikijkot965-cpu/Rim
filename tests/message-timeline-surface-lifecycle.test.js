import test from 'node:test';
import assert from 'node:assert/strict';
import { bindMessageTimelineSurface } from '../src/composition/message-timeline-surface.js';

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

test('message timeline restores owned globals and releases delegated listeners', async () => {
  const previous = Object.fromEntries([
    'rimSearchInConversation',
    'jumpToMessage',
    'rimOpenGlobalMessageSearchResult',
    'setReply',
    'cancelReply',
    'rimLoadMessagesStable',
    'loadMessages',
    'subscribeToMessages',
    'rimResetConversationTimeline'
  ].map(key => [key, () => key]));
  const windowRef = {
    ...previous,
    ...eventTarget(),
    URL: { revokeObjectURL() {}, createObjectURL() { return 'blob:unused'; } }
  };
  const messagesNode = eventTarget();
  const createdControls = [];
  const documentRef = {
    getElementById: id => id === 'messages' ? messagesNode : null,
    createElement: () => {
      const control = { ...eventTarget(), remove() { this.removed = true; } };
      createdControls.push(control);
      return control;
    },
    querySelector: () => null,
    body: { append() {} }
  };
  const disposers = [];
  const surface = bindMessageTimelineSurface({
    messageRepository: {},
    getActiveConversation: () => null,
    getMessages: () => [],
    setMessages() {},
    getUser: () => ({ id: 'u1' }),
    documentRef,
    windowRef,
    lifecycle: { add(dispose) { disposers.push(dispose); } }
  });

  for (const key of Object.keys(previous)) assert.notEqual(windowRef[key], previous[key], key);
  assert.equal(messagesNode.listeners.get('click')?.size, 1);
  assert.equal(windowRef.listeners.get('online')?.size, 1);
  assert.equal(windowRef.listeners.get('rim:e2e-message')?.size, 1);

  const newerJump = () => 'newer-jump';
  windowRef.jumpToMessage = newerJump;
  for (const dispose of disposers.reverse()) dispose();
  await surface.timeline.unsubscribe();

  for (const [key, handler] of Object.entries(previous)) {
    assert.equal(windowRef[key], key === 'jumpToMessage' ? newerJump : handler, key);
  }
  assert.equal(messagesNode.listeners.get('click')?.size, 0);
  assert.equal(windowRef.listeners.get('online')?.size, 0);
  assert.equal(windowRef.listeners.get('rim:e2e-message')?.size, 0);
  assert.equal(createdControls.length, 2);
  assert.ok(createdControls.every(control => control.removed));
});
