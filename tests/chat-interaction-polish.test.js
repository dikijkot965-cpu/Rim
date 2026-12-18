import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { MessageRepository } from '../src/infrastructure/supabase/message-repository.js';
import { ComposerChromeController } from '../src/application/composer-chrome-controller.js';
import { VoiceMessageController } from '../src/application/voice-message-controller.js';
import { ProfileController } from '../src/application/profile-controller.js';

test('reaction upsert targets the live composite unique index', async () => {
  let options;
  const repo = new MessageRepository({ from: () => ({ upsert: async (_row, value) => { options = value; return { error: null }; } }) });
  const result = await repo.react({ messageId: 'm1', userId: 'u1', emoji: '👍' });
  assert.equal(result.ok, true);
  assert.deepEqual(options, { onConflict: 'message_id,user_id,emoji' });
});

test('composer reinitialization does not bind duplicate microphone click handlers', () => {
  const voice = { dataset: {}, listeners: [], addEventListener(type, fn) { this.listeners.push([type, fn]); } };
  const input = { dataset: {}, style: {}, scrollHeight: 40, addEventListener() {} };
  const documentRef = { getElementById(id) { return id === 'rimVoiceBtn' ? voice : id === 'messageInput' ? input : null; }, querySelector() { return null; } };
  const windowRef = { rimStartVoiceMessage() {} };
  new ComposerChromeController({ documentRef, windowRef }).installDomHooks();
  new ComposerChromeController({ documentRef, windowRef }).installDomHooks();
  assert.equal(voice.listeners.filter(([type]) => type === 'click').length, 1);
});

test('profile, message reactions and header gesture contracts remain present', async () => {
  const css = await readFile(new URL('../assets/css/rim.css', import.meta.url), 'utf8');
  const shell = await readFile(new URL('../src/application/conversation-shell-controller.js', import.meta.url), 'utf8');
  const decorations = await readFile(new URL('../src/application/message-decorations-controller.js', import.meta.url), 'utf8');
  const seasonalCss = await readFile(new URL('../assets/css/rim-seasonal-ui.css', import.meta.url), 'utf8');
  const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');
  assert.ok(html.indexOf('rim.css') < html.indexOf('rim-seasonal-ui.css'), 'the final profile overrides must be loaded last');
  assert.match(seasonalCss, /\.rim-public-profile-hero\{[\s\S]*?grid-template-columns:minmax\(0,1fr\)/);
  assert.match(seasonalCss, /\.rim-public-profile-actions\{[\s\S]*?grid-template-columns:minmax\(0,1fr\)/);
  assert.match(css, /\.rim-msg-sheet-panel\{position:fixed!important/);
  assert.match(decorations, /from\('message_reactions'\)/);
  assert.match(decorations, /data-rim-reaction/);
  assert.match(shell, /openUserProfile/);
  assert.match(shell, /520\)/);
  assert.match(shell, /rimSearchInConversation/);
});


test('message action sheet has accessible dialog semantics and seasonal sticker set is theme-gated', async () => {
  const renderer = await readFile(new URL('../src/application/message-list-renderer.js', import.meta.url), 'utf8');
  const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');
  const css = await readFile(new URL('../assets/css/rim.css', import.meta.url), 'utf8');
  const seasonalCss = await readFile(new URL('../assets/css/rim-seasonal-ui.css', import.meta.url), 'utf8');
  assert.match(renderer, /aria-label="Действия с сообщением"/);
  assert.match(renderer, /rim-msg-sheet-grab/);
  assert.match(renderer, /viewportWidth <= 600/);
  assert.match(html, /rim-seasonal-sticker/);
  assert.match(css, /body\[data-theme="new-year"\] \.rim-seasonal-sticker/);
  assert.match(seasonalCss, /\.rim-public-profile\{[\s\S]*?overflow-x:hidden/);
  const profile = await readFile(new URL('../src/application/profile-controller.js', import.meta.url), 'utf8');
  assert.match(profile, /bindPublicProfileGestures/);
  assert.match(profile, /rimSearchInConversation/);
});


test('direct chat exposes the right-side overflow action', async () => {
  const shell = await readFile(new URL('../src/application/conversation-shell-controller.js', import.meta.url), 'utf8');
  assert.match(shell, /getEl\('rimChatMoreBtn'\)/);
  assert.match(shell, /more\.hidden = false/);
});


test('direct header strips information and pinned shortcuts while preserving search/call/overflow', async () => {
  const shell = await readFile(new URL('../src/application/conversation-shell-controller.js', import.meta.url), 'utf8');
  assert.match(shell, /Информация о переписке/);
  assert.match(shell, /pinnedShortcut/);
  assert.match(shell, /rim-chat-call-placeholder/);
  assert.match(shell, /rimChatMoreBtn/);
  const css = await readFile(new URL('../assets/css/rim-seasonal-ui.css', import.meta.url), 'utf8');
  assert.match(css, /\.rim-msg-react-bar\{[\s\S]*?grid-template-columns:repeat\(8,minmax\(0,1fr\)\)/);
  assert.match(css, /\.rim-msg-sheet-item\{[\s\S]*?min-height:46px/);
});


test('existing microphone has one click owner across voice and composer controllers', () => {
  const listeners = [];
  const voice = { dataset: {}, addEventListener(type, handler) { listeners.push([type, handler]); } };
  const input = { dataset: {}, style: {}, scrollHeight: 40, addEventListener() {} };
  const documentRef = {
    getElementById(id) { return id === 'rimVoiceBtn' ? voice : id === 'messageInput' ? input : null; },
    querySelector() { return null; }
  };
  const voiceController = new VoiceMessageController({ documentRef, windowRef: {} });
  voiceController.ensureButton();
  new ComposerChromeController({ documentRef, windowRef: { rimStartVoiceMessage() {} } }).installDomHooks();
  assert.equal(listeners.filter(([type]) => type === 'click').length, 1);
  voiceController.dispose();
});

test('public profile long press opens current direct-chat search; short tap does not', () => {
  const handlers = {};
  const root = {
    addEventListener(type, handler) { handlers[type] = handler; },
    removeEventListener(type) { delete handlers[type]; }
  };
  const calls = [];
  const windowRef = {
    activeConversation: { id: 'direct-1', type: 'direct', other_user_id: 'u1' },
    closeModal() { calls.push('close'); },
    rimSearchInConversation() { calls.push('search'); }
  };
  const controller = new ProfileController({ client: {}, getUser: () => ({ id: 'u1' }), windowRef, documentRef: {} });
  const realSetTimeout = globalThis.setTimeout;
  const realClearTimeout = globalThis.clearTimeout;
  let fireTimer = null;
  let delay = 0;
  globalThis.setTimeout = (callback, ms) => { fireTimer = callback; delay = ms; return 42; };
  globalThis.clearTimeout = () => {};
  try {
    controller.bindPublicProfileGestures(root, 'u1');
    const event = { button: 0, target: { closest: () => null }, preventDefault() {}, stopPropagation() {} };
    handlers.pointerdown(event);
    assert.equal(delay, 520);
    handlers.pointerup();
    assert.deepEqual(calls, [], 'a short tap must not launch conversation search');
    handlers.pointerdown(event);
    fireTimer();
    assert.deepEqual(calls, ['close', 'search']);
  } finally {
    globalThis.setTimeout = realSetTimeout;
    globalThis.clearTimeout = realClearTimeout;
    controller.dispose();
  }
});
