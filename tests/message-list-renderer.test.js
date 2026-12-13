import test from 'node:test';
import assert from 'node:assert/strict';
import { buildMessageArticleHtml, buildMessageActionSheetHtml, findElementByDataValue, renderMentionsHtml, MessageListRenderer } from '../src/application/message-list-renderer.js';

test('message article escapes body and marks own messages', () => {
  const html = buildMessageArticleHtml({
    id: 'm1',
    sender_id: 'u1',
    body: '<script>x</script> hello @ivan',
    created_at: '2026-01-01T12:00:00Z'
  }, {
    currentUserId: 'u1',
    profiles: {},
    messages: []
  });
  assert.match(html, /class="message mine"/);
  assert.match(html, /&lt;script&gt;/);
  assert.match(html, /data-rim-msg="1"/);
  assert.doesNotMatch(html, /onclick="setReply/);
});

test('mentions become delegated actions', () => {
  const html = renderMentionsHtml('hi @bob');
  assert.match(html, /data-rim-msg-action="find-user"/);
  assert.match(html, /data-username="bob"/);
});

test('renderer paints empty state when no messages', async () => {
  const box = { innerHTML: '', scrollHeight: 0, scrollTop: 0, clientHeight: 0, addEventListener() {}, removeEventListener() {}, contains() { return true; } };
  const documentRef = {
    getElementById(id) { return id === 'messages' ? box : null; }
  };
  const renderer = new MessageListRenderer({
    client: { from() { return { select() { return this; }, in() { return Promise.resolve({ data: [], error: null }); } }; }, storage: { from() { return { createSignedUrl: async () => ({ data: null }) }; } } },
    getUser: () => ({ id: 'u1' }),
    getMessages: () => [],
    documentRef,
    windowRef: {}
  });
  await renderer.render();
  assert.match(box.innerHTML, /пока нет сообщений/);
  renderer.dispose();
});

test('local E2E timeline rows are tagged and never show legacy server read receipts', () => {
  const html = buildMessageArticleHtml({
    id: 'e2e-1', sender_id: 'u1', body: 'private text', created_at: '2026-01-01T12:00:00Z',
    _rimE2E: true, _rimLocalOnly: true, _rimEncrypted: true
  }, { currentUserId: 'u1', profiles: {}, messages: [], peerReadAt: Date.now() + 100000 });
  assert.match(html, /data-rim-local-only="true"/);
  assert.match(html, /data-rim-e2e="true"/);
  assert.doesNotMatch(html, /rim-send-check/);
});

test('message action sheet escapes untrusted message IDs in every data attribute', () => {
  const hostileId = 'm1\" data-x=\"1\"><img src=x onerror=alert(1)>';
  const html = buildMessageActionSheetHtml(hostileId, false, 'group');
  assert.match(html, /data-message-id=\"m1&quot; data-x=&quot;1&quot;&gt;&lt;img src=x onerror=alert\(1\)&gt;\"/);
  assert.doesNotMatch(html, /data-message-id=\"m1\" data-x=/);
  assert.doesNotMatch(html, /onclick=/i);
  assert.equal((html.match(/data-message-id=/g) || []).length, 14);
});

test('message DOM lookup compares opaque IDs as data instead of building CSS selectors', () => {
  const hostileId = 'm1\"] , * { display:none }';
  const expected = { dataset: { id: hostileId } };
  let requestedSelector = null;
  const root = { querySelectorAll(selector) { requestedSelector = selector; return [{ dataset: { id: 'other' } }, expected]; } };
  assert.equal(findElementByDataValue(root, '.message[data-id]', 'id', hostileId), expected);
  assert.equal(requestedSelector, '.message[data-id]');
  assert.equal(findElementByDataValue(root, '.message[data-id]', 'id', 'missing'), null);
});

test('message DOM lookup handles absent roots and normalizes numeric IDs', () => {
  assert.equal(findElementByDataValue(null, '[data-id]', 'id', 'm1'), null);
  const numeric = { dataset: { id: '42' } };
  assert.equal(findElementByDataValue({ querySelectorAll: () => [numeric] }, '[data-id]', 'id', 42), numeric);
});

test('E2E media renders a delegated decrypt action without exposing its key in HTML', () => {
  const media = {
    version: 1, algorithm: 'AES-256-GCM', messageId: 'media-1', senderId: 'user-a',
    path: 'user-a/conversation-1/e2e/media-1.bin',
    key: 'A'.repeat(43), iv: 'A'.repeat(16), sha256: 'A'.repeat(43),
    mimeType: 'image/png', size: 100
  };
  const html = buildMessageArticleHtml({
    id: 'user-a:media-1', sender_id: 'user-a', body: '',
    created_at: '2026-01-01T12:00:00Z', _rimE2E: true,
    _rimLocalOnly: true, _rimEncrypted: true, _rimE2EMedia: media
  }, { currentUserId: 'user-a', profiles: {}, messages: [] });
  assert.match(html, /data-rim-e2e-media-id="user-a:media-1"/);
  assert.match(html, /Открыть защищённое изображение/);
  assert.doesNotMatch(html, /A{43}/);
  assert.doesNotMatch(html, /media-1\.bin/);
});


test('encrypted E2E outbox messages visibly show pending delivery state', () => {
  const html = buildMessageArticleHtml({
    id: 'user-a:queue-1', sender_id: 'user-a', body: 'queued secret',
    created_at: '2026-01-01T12:00:00Z', _rimE2E: true, _rimLocalOnly: true,
    _rimOutboxPending: true, _rimE2EOutboxPending: true
  }, { currentUserId: 'user-a', profiles: {}, messages: [] });
  assert.match(html, /ожидает отправки/);
  assert.match(html, /data-rim-e2e="true"/);
  assert.doesNotMatch(html, /rim-send-check/);
});
