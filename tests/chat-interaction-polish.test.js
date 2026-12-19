import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { MessageRepository } from '../src/infrastructure/supabase/message-repository.js';
import { ComposerChromeController } from '../src/application/composer-chrome-controller.js';
import { VoiceMessageController } from '../src/application/voice-message-controller.js';
import { ProfileController } from '../src/application/profile-controller.js';

test('reaction insertion creates the user/message/emoji tuple when it is not present', async () => {
  let inserted;
  const client = {
    from: () => ({
      select() { return this; },
      eq() { return this; },
      maybeSingle: async () => ({ data: null, error: null }),
      insert: async row => { inserted = row; return { error: null }; }
    })
  };
  const repository = new MessageRepository(client);
  const result = await repository.react({ messageId: 'm1', userId: 'u1', emoji: '👍' });
  assert.equal(result.ok, true);
  assert.deepEqual(inserted, { message_id: 'm1', user_id: 'u1', emoji: '👍' });
});

test('reacting with the same emoji removes the existing user/message/emoji tuple', async () => {
  let deleted = false;
  const client = {
    from: () => ({
      select() { return this; },
      eq() { return this; },
      delete() { return this; },
      maybeSingle: async () => ({ data: { message_id: 'm1' }, error: null })
    })
  };
  const originalFrom = client.from;
  client.from = table => {
    const query = originalFrom(table);
    query.maybeSingle = async () => ({ data: deleted ? null : { message_id: 'm1' }, error: null });
    query.delete = () => { deleted = true; return query; };
    return query;
  };
  const repository = new MessageRepository(client);
  const result = await repository.react({ messageId: 'm1', userId: 'u1', emoji: '👍' });
  assert.equal(result.ok, true);
  assert.deepEqual(result.value, { active: false, emoji: '👍' });
  assert.equal(deleted, true);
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
  assert.doesNotMatch(profile, /bindPublicProfileGestures|rimSearchInConversation/);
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
  assert.match(shell, /getEl\('rimChatCallPlaceholder'\)/);
  assert.match(shell, /call\.disabled = true/);
  assert.match(shell, /rimChatMoreBtn/);
  const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');
  assert.match(html, /class="icon-btn rim-chat-call-placeholder"/);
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

test('public profile does not hijack header gestures; chat shell owns long-press search', async () => {
  const profileSource = await readFile(new URL('../src/application/profile-controller.js', import.meta.url), 'utf8');
  const shellSource = await readFile(new URL('../src/application/conversation-shell-controller.js', import.meta.url), 'utf8');
  const controller = new ProfileController({
    client: {},
    getUser: () => ({ id: 'u1' }),
    windowRef: {},
    documentRef: {}
  });
  assert.equal(typeof controller.bindPublicProfileGestures, 'undefined');
  assert.doesNotMatch(profileSource, /bindPublicProfileGestures|rimSearchInConversation/);
  assert.match(shellSource, /rimSearchInConversation/);
  assert.match(shellSource, /520\)/);
  controller.dispose();
});
