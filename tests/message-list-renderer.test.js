import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { buildMessageArticleHtml, buildMessageActionSheetHtml, findElementByDataValue, isSwipeReplyGesture, renderMentionsHtml, MessageListRenderer } from '../src/application/message-list-renderer.js';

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

test('emoji picker accepts a keyboard-entered custom reaction', () => {
  const html = buildMessageActionSheetHtml('m-custom');
  assert.match(html, /data-rim-emoji-custom-input/);
  assert.match(html, /data-rim-emoji-custom-send/);
  assert.match(html, /data-message-id="m-custom"/);
  assert.match(html, /эмодзи с клавиатуры/);
});

test('message action sheet escapes untrusted message IDs in every data attribute', () => {
  const hostileId = 'm1\" data-x=\"1\"><img src=x onerror=alert(1)>';
  const html = buildMessageActionSheetHtml(hostileId, false, 'group');
  assert.match(html, /data-message-id=\"m1&quot; data-x=&quot;1&quot;&gt;&lt;img src=x onerror=alert\(1\)&gt;\"/);
  assert.doesNotMatch(html, /data-message-id=\"m1\" data-x=/);
  assert.doesNotMatch(html, /onclick=/i);
  assert.ok((html.match(/data-message-id=/g) || []).length > 200, 'the full emoji catalog should be rendered with the same escaped message ID');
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


test('timeline appends only the new message and reuses cached sender profiles', async () => {
  let html = '';
  let fullWrites = 0;
  let appendWrites = 0;
  let profileQueries = 0;
  const box = {
    get innerHTML() { return html; },
    set innerHTML(value) { fullWrites += 1; html = value; },
    insertAdjacentHTML(position, value) { assert.equal(position, 'beforeend'); appendWrites += 1; html += value; },
    scrollHeight: 100, scrollTop: 0, clientHeight: 200,
    addEventListener() {}, removeEventListener() {}, contains() { return true; },
    querySelectorAll(selector) {
      if (selector !== '.message[data-id]') return [];
      return [...html.matchAll(/<article class="message[^"]*"[^>]*data-id="([^"]+)"/g)]
        .map(match => ({ dataset: { id: match[1].replace(/&quot;/g, '"').replace(/&amp;/g, '&') } }));
    }
  };
  const documentRef = { getElementById: id => id === 'messages' ? box : null };
  const client = {
    from(table) {
      assert.equal(table, 'profiles');
      return {
        select() { return this; },
        in(ids) {
          profileQueries += 1;
          return Promise.resolve({
            data: ids.map(id => ({ id, display_name: 'User ' + id, name_color: null })),
            error: null
          });
        }
      };
    },
    storage: { from() { return { createSignedUrl: async () => ({ data: null }) }; } }
  };
  let rows = [{ id: 'm1', sender_id: 'u2', body: 'first', created_at: '2026-01-01T10:00:00Z' }];
  const renderer = new MessageListRenderer({
    client, getUser: () => ({ id: 'u1' }), getMessages: () => rows,
    documentRef, windowRef: {}
  });
  await renderer.render();
  rows = [...rows, { id: 'm2', sender_id: 'u2', body: 'second', created_at: '2026-01-01T10:00:01Z' }];
  await renderer.render();
  await new Promise(resolve => setImmediate(resolve));

  assert.equal(fullWrites, 1, 'the existing message DOM should not be replaced on append');
  assert.equal(appendWrites, 1, 'the new message should be appended as a delta');
  assert.equal(profileQueries, 1, 'the sender profile should be loaded once and reused');
  assert.equal((html.match(/<article class="message/g) || []).length, 2);
  renderer.dispose();
});


test('message timeline paints text before a slow profile lookup resolves', async () => {
  let resolveProfiles;
  let profileQueries = 0;
  const profileRequest = new Promise(resolve => { resolveProfiles = resolve; });
  const box = {
    innerHTML: '',
    scrollHeight: 40, scrollTop: 0, clientHeight: 40,
    addEventListener() {}, removeEventListener() {}, contains() { return true; },
    querySelectorAll() { return []; }
  };
  const client = {
    from() {
      const query = {
        select() { return query; },
        in() { profileQueries += 1; return profileRequest; }
      };
      return query;
    },
    storage: { from() { return { createSignedUrl: async () => ({ data: null, error: null }) }; } }
  };
  const renderer = new MessageListRenderer({
    client,
    getUser: () => ({ id: 'u1' }),
    getMessages: () => [{ id: 'm1', sender_id: 'u2', body: 'Отображается сразу', created_at: '2026-01-01T12:00:00Z' }],
    documentRef: { getElementById: id => id === 'messages' ? box : null },
    windowRef: {}
  });

  const rendering = renderer.render();
  assert.match(box.innerHTML, /Отображается сразу/);
  assert.equal(profileQueries, 0, 'profile lookup should be scheduled after the synchronous first paint');
  await Promise.resolve();
  assert.equal(profileQueries, 1);
  resolveProfiles({ data: [], error: null });
  await rendering;
  await new Promise(resolve => setImmediate(resolve));
  renderer.dispose();
});

test('pending outgoing messages are marked as not yet delivered', () => {
  const html = buildMessageArticleHtml({
    id: 'pending-1', sender_id: 'u1', body: 'sending',
    created_at: '2026-01-01T12:00:00Z', _rimPending: true
  }, { currentUserId: 'u1', profiles: {}, messages: [] });
  assert.match(html, /data-rim-pending="true"/);
  assert.match(html, /Отправляется/);
  assert.doesNotMatch(html, /rim-send-check/);
});

test('reply previews use a prebuilt message index without changing visible content', () => {
  const messages = [
    { id: 'parent-1', sender_id: 'u2', body: 'Исходное сообщение' },
    { id: 'reply-1', sender_id: 'u1', body: 'Ответ', reply_to_message_id: 'parent-1' }
  ];
  const messageById = new Map(messages.map(row => [String(row.id), row]));
  const html = buildMessageArticleHtml(messages[1], { currentUserId: 'u1', messages, messageById });
  assert.match(html, /Ответ на: Исходное сообщение/);
});

test('profile DOM enrichment scans the message list in batches, not once per message', async () => {
  let scans = 0;
  const rows = Array.from({ length: 80 }, (_, i) => ({ id: 'm' + i, sender_id: 'u2', body: 'message ' + i, created_at: '2026-01-01T10:00:00Z' }));
  const box = {
    innerHTML: '', scrollHeight: 100, scrollTop: 0, clientHeight: 100,
    addEventListener() {}, removeEventListener() {}, contains() { return true; },
    querySelectorAll() { scans += 1; return []; }
  };
  const client = { from() { return { select() { return this; }, in(ids) { return Promise.resolve({ data: ids.map(id => ({ id, display_name: 'User ' + id })), error: null }); } }; }, storage: { from() { return { createSignedUrl: async () => ({ data: null, error: null }) }; } } };
  const renderer = new MessageListRenderer({ client, getUser: () => ({ id: 'u1' }), getMessages: () => rows, documentRef: { getElementById: id => id === 'messages' ? box : null }, windowRef: {} });
  await renderer.render();
  await new Promise(resolve => setImmediate(resolve));
  assert.ok(scans <= 2, 'expected at most one scan for initial paint and one for profile enrichment; got ' + scans);
  renderer.dispose();
});

test('message action sheet exposes a searchable full emoji picker beyond quick reactions', () => {
  const html = buildMessageActionSheetHtml('message-1', false, 'direct');
  assert.match(html, /data-rim-emoji-open/);
  assert.match(html, /data-rim-emoji-picker/);
  assert.match(html, /data-rim-emoji-search/);
  assert.match(html, /data-rim-emoji-filter="animals"/);
  assert.match(html, /data-emoji="🦖"/);
  assert.ok((html.match(/data-rim-emoji-choice=/g) || []).length > 100);
});

test('message action sheet includes a dedicated New Year reaction category', () => {
  const html = buildMessageActionSheetHtml('m-new-year', false, 'direct');
  assert.match(html, /data-rim-emoji-filter="new-year"/);
  assert.match(html, /data-emoji-category="new-year"/);
  assert.match(html, /data-emoji="🎄"/);
  assert.match(html, /data-emoji="🎁"/);
  assert.match(html, /data-emoji="🔴"/);
  assert.match(html, /data-emoji="🟡"/);
});

test('left swipe gesture is distinguished from vertical scroll and short movement', () => {
  assert.equal(isSwipeReplyGesture({ x: 180, y: 80 }, { x: 105, y: 90 }), true);
  assert.equal(isSwipeReplyGesture({ x: 180, y: 80 }, { x: 105, y: 190 }), false);
  assert.equal(isSwipeReplyGesture({ x: 180, y: 80 }, { x: 145, y: 82 }), false);
  assert.equal(isSwipeReplyGesture(null, { x: 0, y: 0 }), false);
});

test('message action sheet includes reply, forward and all-emoji entry points', () => {
  const html = buildMessageActionSheetHtml('m-gesture');
  assert.match(html, /data-rim-emoji-open/);
  assert.match(html, /data-rim-msg-action="reply"/);
  assert.match(html, /data-rim-msg-action="forward"/);
});

test('floating message popup exposes reply, copy, forward, pin and owner-only destructive actions', () => {
  const own = buildMessageActionSheetHtml('m-owner', true, 'direct');
  const other = buildMessageActionSheetHtml('m-other', false, 'direct');
  assert.match(own, /rim-msg-menu-list/);
  assert.match(own, /aria-label="Ответить"/);
  assert.match(own, /aria-label="Копировать"/);
  assert.match(own, /aria-label="Переправить"/);
  assert.match(own, /aria-label="Закрепить"/);
  assert.match(own, /aria-label="Сжечь"/);
  assert.match(own, /data-rim-msg-action="favorite"/);
  assert.match(own, /data-rim-msg-action="edit"/);
  assert.doesNotMatch(other, /aria-label="Сжечь"/);
  assert.doesNotMatch(other, /data-rim-msg-action="edit"/);
});


test('opening the full reaction picker does not autofocus search', () => {
  const source = fs.readFileSync(new URL('../src/application/message-list-renderer.js', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /picker\?\.querySelector\?\.\('\[data-rim-emoji-search\]'\)\?\.focus/);
});

test('message action sheet and emoji grid retain compact mobile dimensions', () => {
  const styles = fs.readFileSync(new URL('../assets/css/rim.css', import.meta.url), 'utf8');
  assert.match(styles, /\.rim-msg-sheet-panel\{max-height:min\(64dvh,520px\)/);
  assert.match(styles, /\.rim-msg-react\{flex:0 0 34px;width:34px;height:34px/);
  assert.match(styles, /\.rim-emoji-grid\{grid-template-columns:repeat\(9,minmax\(0,1fr\)\);gap:2px;max-height:140px/);
});


test('mobile message action popup is anchored to the selected bubble rather than docked to the screen edge', () => {
  const source = fs.readFileSync(new URL('../src/application/message-list-renderer.ts', import.meta.url), 'utf8');
  const styles = fs.readFileSync(new URL('../assets/css/rim.css', import.meta.url), 'utf8');
  assert.match(source, /preferredLeft = rect \? \(mine \? rect\.right - width : rect\.left\)/);
  assert.match(source, /rect\.bottom \+ 8/);
  assert.match(styles, /#rimMsgSheet\.rim-msg-sheet\{[\s\S]*?display:block!important/);
  assert.match(styles, /#rimMsgSheet \.rim-msg-sheet-backdrop\{[\s\S]*?background:transparent!important/);
  assert.match(styles, /#rimMsgSheet \.rim-msg-menu-item\{[\s\S]*?min-height:56px!important/);
});

test('reopening the same conversation repaints after the host inserts a loading placeholder', async () => {
  let html = '';
  const box = {
    get innerHTML() { return html; },
    set innerHTML(value) { html = value; },
    insertAdjacentHTML(_position, value) { html += value; },
    scrollHeight: 100, scrollTop: 0, clientHeight: 100,
    addEventListener() {}, removeEventListener() {}, contains() { return true; },
    querySelectorAll(selector) {
      if (selector !== '.message[data-id]') return [];
      return [...html.matchAll(/<article class="message[^"]*"[^>]*data-id="([^"]+)"/g)]
        .map(match => ({ dataset: { id: match[1].replace(/&quot;/g, '"').replace(/&amp;/g, '&') } }));
    }
  };
  const messages = [{ id: 'same-message', sender_id: 'u1', body: 'История должна вернуться', created_at: '2026-01-01T10:00:00Z' }];
  const renderer = new MessageListRenderer({
    client: { storage: { from() { return { createSignedUrl: async () => ({ data: null }) }; } } },
    getUser: () => ({ id: 'u1' }),
    getMessages: () => messages,
    getActiveConversation: () => ({ id: 'same-dm' }),
    documentRef: { getElementById: id => id === 'messages' ? box : null },
    windowRef: {}
  });
  await renderer.render();
  assert.match(html, /История должна вернуться/);
  html = '<div class="rim-msg-loading">Открываем переписку…</div>';
  await renderer.render();
  assert.match(html, /История должна вернуться/);
  assert.doesNotMatch(html, /rim-msg-loading/);
  renderer.dispose();
});

test('switching conversations starts at the newest message instead of retaining the previous chat scroll position', async () => {
  let active = { id: 'chat-a' };
  let html = '';
  const box = {
    get innerHTML() { return html; }, set innerHTML(value) { html = value; },
    insertAdjacentHTML(_position, value) { html += value; },
    scrollHeight: 1000, scrollTop: 0, clientHeight: 300,
    addEventListener() {}, removeEventListener() {}, contains() { return true; },
    querySelectorAll(selector) {
      if (selector !== '.message[data-id]') return [];
      return [...html.matchAll(/<article class="message[^"]*"[^>]*data-id="([^"]+)"/g)]
        .map(match => ({ dataset: { id: match[1] } }));
    }
  };
  let messages = [{ id: 'a1', sender_id: 'u1', body: 'История первого чата', created_at: '2026-01-01T10:00:00Z' }];
  const renderer = new MessageListRenderer({
    client: { storage: { from() { return { createSignedUrl: async () => ({ data: null }) }; } } },
    getUser: () => ({ id: 'u1' }), getMessages: () => messages,
    getActiveConversation: () => active,
    documentRef: { getElementById: id => id === 'messages' ? box : null }, windowRef: {}
  });
  await renderer.render();
  box.scrollTop = 120;
  active = { id: 'chat-b' };
  messages = [{ id: 'b1', sender_id: 'u1', body: 'Последнее сообщение второго чата', created_at: '2026-01-01T11:00:00Z' }];
  await renderer.render();
  assert.equal(box.scrollTop, box.scrollHeight);
  assert.match(html, /Последнее сообщение второго чата/);
  renderer.dispose();
});

test('renderer cache is scoped to the active conversation', async () => {
  let active = { id: 'chat-a' };
  let html = '';
  const box = {
    get innerHTML() { return html; }, set innerHTML(value) { html = value; },
    insertAdjacentHTML(_position, value) { html += value; },
    scrollHeight: 100, scrollTop: 0, clientHeight: 100,
    addEventListener() {}, removeEventListener() {}, contains() { return true; },
    querySelectorAll(selector) {
      if (selector !== '.message[data-id]') return [];
      return [...html.matchAll(/<article class="message[^"]*"[^>]*data-id="([^"]+)"/g)]
        .map(match => ({ dataset: { id: match[1] } }));
    }
  };
  const messages = [{ id: 'same-id', sender_id: 'u1', body: 'Первый чат', created_at: '2026-01-01T10:00:00Z' }];
  const renderer = new MessageListRenderer({
    client: { storage: { from() { return { createSignedUrl: async () => ({ data: null }) }; } } },
    getUser: () => ({ id: 'u1' }), getMessages: () => messages,
    getActiveConversation: () => active,
    documentRef: { getElementById: id => id === 'messages' ? box : null }, windowRef: {}
  });
  await renderer.render();
  active = { id: 'chat-b' };
  messages[0] = { ...messages[0], body: 'Второй чат' };
  await renderer.render();
  assert.match(html, /Второй чат/);
  assert.doesNotMatch(html, /Первый чат/);
  renderer.dispose();
});


test('a normal message tap opens the complete action sheet', async () => {
  const handlers = {};
  const root = {
    innerHTML: '', scrollHeight: 0, scrollTop: 0, clientHeight: 0,
    addEventListener(type, handler) { handlers[type] = handler; },
    removeEventListener() {},
    contains() { return true; }
  };
  const panel = { style: {}, focus() {} };
  let appendedSheet = null;
  const documentRef = {
    body: { appendChild(node) { appendedSheet = node; } },
    documentElement: { clientWidth: 400, clientHeight: 700 },
    getElementById(id) { return id === 'messages' ? root : null; },
    createElement() {
      return {
        style: {}, dataset: {},
        querySelector(selector) { return selector === '.rim-msg-sheet-panel' ? panel : null; },
        addEventListener() {}
      };
    }
  };
  const renderer = new MessageListRenderer({
    client: {}, getUser: () => ({ id: 'me' }), getMessages: () => [],
    getActiveConversation: () => ({ id: 'dm-1', type: 'direct' }),
    documentRef, windowRef: { innerWidth: 400, innerHeight: 700, getSelection: () => '' }
  });
  await renderer.render();
  const message = {
    dataset: { id: 'message-1' },
    classList: { contains: () => true }
  };
  handlers.click({
    target: { closest(selector) { return selector === '.message[data-id]' ? message : null; } }
  });
  assert.ok(appendedSheet);
  assert.equal(appendedSheet.id, 'rimMsgSheet');
  assert.match(appendedSheet.innerHTML, /data-rim-msg-action="reply"/);
  assert.match(appendedSheet.innerHTML, /data-rim-msg-action="forward"/);
  assert.match(appendedSheet.innerHTML, /data-rim-emoji-open/);
  assert.match(appendedSheet.innerHTML, /aria-label="Копировать"/);
  renderer.dispose();
});


test('a short Android touch tap opens the message action sheet without waiting for a synthetic click', async () => {
  const handlers = {};
  const root = {
    innerHTML: '', scrollHeight: 0, scrollTop: 0, clientHeight: 0,
    addEventListener(type, handler) { handlers[type] = handler; },
    removeEventListener() {}, contains(node) { return node === message; }
  };
  const panel = { style: {}, focus() {} };
  let appendedSheet = null;
  const documentRef = {
    body: { appendChild(node) { appendedSheet = node; } },
    documentElement: { clientWidth: 390, clientHeight: 780 },
    getElementById(id) { return id === 'messages' ? root : null; },
    createElement() {
      return {
        style: {}, dataset: {},
        querySelector(selector) { return selector === '.rim-msg-sheet-panel' ? panel : null; },
        addEventListener() {}
      };
    }
  };
  const message = {
    dataset: { id: 'touch-message' }, isConnected: true,
    classList: { contains: () => false }
  };
  const target = { closest(selector) {
    if (selector === '.message[data-id]') return message;
    return null;
  } };
  const renderer = new MessageListRenderer({
    client: {}, getUser: () => ({ id: 'me' }), getMessages: () => [],
    getActiveConversation: () => ({ id: 'dm-touch', type: 'direct' }),
    documentRef, windowRef: { innerWidth: 390, innerHeight: 780, getSelection: () => '' }
  });
  await renderer.render();
  handlers.pointerdown({ target, clientX: 80, clientY: 120, pointerType: 'touch', pointerId: 1 });
  handlers.pointerup({ target, clientX: 82, clientY: 121, pointerType: 'touch', pointerId: 1 });
  assert.equal(appendedSheet, null, 'the menu must not exist under the finger during synthesized click hit-testing');
  await new Promise(resolve => setTimeout(resolve, 60));
  assert.ok(appendedSheet);
  assert.equal(appendedSheet.id, 'rimMsgSheet');
  assert.match(appendedSheet.innerHTML, /data-rim-msg-action="copy"/);
  assert.match(appendedSheet.innerHTML, /data-rim-msg-action="forward"/);
  assert.match(appendedSheet.innerHTML, /data-rim-msg-action="react"/);
  renderer.dispose();
});


test('same-chat full rerender preserves the reading position while reading history', async () => {
  let html = '';
  let scrollTop = 0;
  const positions = { m1: 0, m2: 200, m3: 400 };
  const box = {
    get innerHTML() { return html; },
    set innerHTML(value) { html = value; scrollTop = 0; },
    get scrollTop() { return scrollTop; },
    set scrollTop(value) { scrollTop = value; },
    scrollHeight: 1000,
    clientHeight: 300,
    getBoundingClientRect() { return { top: 100, bottom: 400 }; },
    addEventListener() {},
    removeEventListener() {},
    contains() { return true; },
    querySelectorAll(selector) {
      if (selector !== '.message[data-id]') return [];
      const ids = [...html.matchAll(/data-id="([^"]+)"/g)].map(match => match[1]);
      return ids.map(id => ({
        dataset: { id },
        getBoundingClientRect() {
          const top = 100 + positions[id] - scrollTop;
          return { top, bottom: top + 40 };
        }
      }));
    }
  };
  const rows = [
    { id: 'm1', sender_id: 'u2', body: 'Первая запись', created_at: '2026-01-01T10:00:00Z' },
    { id: 'm2', sender_id: 'u2', body: 'Видимая запись', created_at: '2026-01-01T10:00:01Z' },
    { id: 'm3', sender_id: 'u2', body: 'Третья запись', created_at: '2026-01-01T10:00:02Z' }
  ];
  const client = {
    from() {
      return {
        select() { return this; },
        in() { return Promise.resolve({ data: [], error: null }); }
      };
    },
    storage: { from() { return { createSignedUrl: async () => ({ data: null, error: null }) }; } }
  };
  const renderer = new MessageListRenderer({
    client,
    getUser: () => ({ id: 'u1' }),
    getMessages: () => rows,
    getActiveConversation: () => ({ id: 'chat-a' }),
    documentRef: { getElementById: id => id === 'messages' ? box : null },
    windowRef: {}
  });

  await renderer.render();
  scrollTop = 220;
  const previousAnchorTop = box.querySelectorAll('.message[data-id]')
    .find(node => node.dataset.id === 'm2').getBoundingClientRect().top;
  renderer.hasRenderedTimeline = false; // simulate a same-chat profile refresh invalidating the DOM cache
  positions.m2 = 260; // simulate content inserted above the visible message
  await renderer.render();

  const restoredAnchor = box.querySelectorAll('.message[data-id]').find(node => node.dataset.id === 'm2');
  assert.ok(restoredAnchor);
  const restoredRect = restoredAnchor.getBoundingClientRect();
  const viewportRect = box.getBoundingClientRect();
  assert.equal(restoredRect.top, previousAnchorTop, 'the same visible message must remain at the same viewport offset');
  assert.ok(restoredRect.bottom > viewportRect.top);
  assert.ok(restoredRect.top < viewportRect.bottom);
  renderer.dispose();
});


test('a second touch pointer cannot cancel or complete the active message gesture', async () => {
  const handlers = {};
  const root = {
    innerHTML: '', scrollHeight: 0, scrollTop: 0, clientHeight: 0,
    addEventListener(type, handler) { handlers[type] = handler; },
    removeEventListener() {}, contains(node) { return node === message; }
  };
  const panel = { style: {}, focus() {} };
  let appendedSheet = null;
  let activeConversation = { id: 'dm-multitouch', type: 'direct' };
  const documentRef = {
    body: { appendChild(node) { appendedSheet = node; } },
    documentElement: { clientWidth: 390, clientHeight: 780 },
    getElementById(id) { return id === 'messages' ? root : (id === 'rimMsgSheet' ? appendedSheet : null); },
    createElement() {
      return {
        style: {}, dataset: {},
        querySelector(selector) { return selector === '.rim-msg-sheet-panel' ? panel : null; },
        addEventListener() {},
        remove() { appendedSheet = null; }
      };
    }
  };
  const message = {
    dataset: { id: 'multi-touch-message' }, isConnected: true,
    classList: { contains: () => false }
  };
  const target = { closest(selector) {
    if (selector === '.message[data-id]') return message;
    return null;
  } };
  const renderer = new MessageListRenderer({
    client: {}, getUser: () => ({ id: 'me' }), getMessages: () => [],
    getActiveConversation: () => activeConversation,
    documentRef, windowRef: { innerWidth: 390, innerHeight: 780, getSelection: () => '' }
  });
  await renderer.render();

  handlers.pointerdown({ target, clientX: 80, clientY: 120, pointerType: 'touch', pointerId: 1 });
  const firstPointerTimer = renderer.longPressTimer;
  handlers.pointerdown({ target, clientX: 81, clientY: 120, pointerType: 'touch', pointerId: 2 });
  handlers.pointermove({ target, clientX: 220, clientY: 120, pointerType: 'touch', pointerId: 2 });
  assert.equal(renderer.longPressTimer, firstPointerTimer, 'movement from another pointer must not cancel the active long press');
  handlers.pointercancel({ target, pointerId: 2 });
  handlers.pointerup({ target, clientX: 82, clientY: 121, pointerType: 'touch', pointerId: 2 });
  await new Promise(resolve => setTimeout(resolve, 60));
  assert.equal(appendedSheet, null, 'an unrelated pointer must not open the action sheet');

  handlers.pointerup({ target, clientX: 82, clientY: 121, pointerType: 'touch', pointerId: 1 });
  await new Promise(resolve => setTimeout(resolve, 60));
  assert.ok(appendedSheet, 'the original pointer must retain ownership of its tap');
  assert.equal(appendedSheet.id, 'rimMsgSheet');
  activeConversation = { id: 'dm-other', type: 'direct' };
  await renderer.render();
  assert.equal(appendedSheet, null, 'switching conversations must close the previous message action sheet');
  renderer.dispose();
});


test('soft-deleted messages render a tombstone and never expose stale media', () => {
  const html = buildMessageArticleHtml({
    id: 'deleted-1', sender_id: 'u1', body: 'private text that must be cleared',
    image_path: 'private/secret.jpg', sticker_id: 'sticker-secret',
    deleted_at: '2026-12-30T10:00:00Z', created_at: '2026-12-30T09:00:00Z'
  }, { currentUserId: 'u1', imageUrls: { 'deleted-1': 'https://example.invalid/signed-secret' } });
  assert.match(html, /data-rim-deleted="true"/);
  assert.match(html, /Сообщение удалено/);
  assert.doesNotMatch(html, /private text that must be cleared/);
  assert.doesNotMatch(html, /signed-secret/);
  assert.doesNotMatch(html, /sticker-secret/);
});
