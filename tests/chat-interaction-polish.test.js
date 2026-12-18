import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { MessageRepository } from '../src/infrastructure/supabase/message-repository.js';
import { ComposerChromeController } from '../src/application/composer-chrome-controller.js';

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
  assert.match(css, /\.rim-public-profile-hero\{flex-direction:column/);
  assert.match(css, /\.rim-public-profile-actions\{grid-template-columns:minmax\(0,1fr\)/);
  assert.match(css, /\.rim-msg-sheet-panel\{position:fixed!important/);
  assert.match(decorations, /from\('message_reactions'\)/);
  assert.match(decorations, /data-rim-reaction/);
  assert.match(shell, /openUserProfile/);
  assert.match(shell, /520\)/);
  assert.match(shell, /rimSearchInConversation/);
});
