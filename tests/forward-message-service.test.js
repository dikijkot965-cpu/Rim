import test from 'node:test';
import assert from 'node:assert/strict';
import { ForwardMessageService } from '../src/application/forward-message-service.js';

test('forward target selection uses escaped data attributes and delegated dispatch', () => {
  const messageId = 'm1\" onclick=\"alert(1)';
  const conversationId = 'c2\" onmouseover=\"alert(2)';
  let html = ''; let clickHandler = null; let forwarded = null;
  const root = { addEventListener(type, handler) { if (type === 'click') clickHandler = handler; } };
  const document = { getElementById: id => id === 'modalRoot' ? root : null };
  const service = new ForwardMessageService({
    client: {}, getUser: () => ({ id: 'u1' }),
    getMessages: () => [],
    getConversations: () => [{ id: conversationId, type: 'direct', other_profile: { display_name: 'Captain' } }],
    getActiveConversation: () => ({ id: 'c1' }),
    documentRef: document,
    showModal: value => { html = value; },
    windowRef: { document, rimForwardMessage: (message, conversation) => { forwarded = { message, conversation }; } }
  });
  service.chooseTarget(messageId);
  assert.doesNotMatch(html, /\sonclick\s*=/i);
  assert.match(html, /data-message-id=\"m1&quot; onclick=&quot;alert\(1\)\"/);
  assert.match(html, /data-conversation-id=\"c2&quot; onmouseover=&quot;alert\(2\)\"/);
  assert.equal(typeof clickHandler, 'function');
  clickHandler({ target: { closest: selector => selector === '[data-rim-forward-action]' ? { dataset: { rimForwardAction: 'choose', messageId, conversationId } } : null } });
  assert.deepEqual(forwarded, { message: messageId, conversation: conversationId });
});
