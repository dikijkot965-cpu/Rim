import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

test('app routes conversation list load through ConversationListController', () => {
  const app = readFileSync(join(root, 'src/app.js'), 'utf8');
  const entrypoints = readFileSync(join(root, 'src/composition/legacy-entrypoint-surface.js'), 'utf8');
  assert.match(app, /bindLegacyEntrypointSurface/);
  assert.match(entrypoints, /conversationList\.load\(\)/);
  assert.match(app, /setConversations:\s*legacy\.setConversations/);
  assert.match(app, /4\.1\.8-iteration\.163/);
});

test('legacy context exposes setConversations for modular list load', () => {
  const html = readFileSync(join(root, 'index.html'), 'utf8');
  assert.match(html, /setConversations:\s*rows\s*=>\s*\{\s*conversations\s*=/);
});

test('conversation repository defines listForUser', () => {
  const source = readFileSync(join(root, 'src/infrastructure/supabase/conversation-repository.js'), 'utf8');
  assert.match(source, /async listForUser\(userId\)/);
});


test('initial chat list hydrates peer identity and activity concurrently before its first paint', () => {
  const list = readFileSync(join(root, 'src/application/conversation-list-controller.js'), 'utf8');
  const repo = readFileSync(join(root, 'src/infrastructure/supabase/conversation-repository.js'), 'utf8');
  const state = readFileSync(join(root, 'src/application/conversation-state-controller.js'), 'utf8');
  const composition = readFileSync(join(root, 'src/composition/conversation-session-surface.js'), 'utf8');
  assert.match(repo, /last_message_at/);
  assert.match(repo, /_rimLastMessageAt: conversation\.last_message_at \|\| conversation\.created_at/);
  const peerHydration = list.indexOf('const peerHydration = (async () =>');
  const activityHydration = list.indexOf('const activityHydration = (async () =>');
  const joinedHydration = list.indexOf('await Promise.all([peerHydration, activityHydration])');
  const paint = list.indexOf('this.paintList();', joinedHydration);
  assert.ok(peerHydration >= 0 && activityHydration > peerHydration, 'both independent hydration tasks are created');
  assert.ok(joinedHydration > activityHydration, 'the controller joins both hydration tasks');
  assert.ok(paint > joinedHydration, 'the stable list is painted only after both hydration tasks finish');
  assert.match(list, /this\.hydrateActivity\(null, \{ render: false \}\)/);
  assert.match(list, /pendingFirstPaintToken/);
  assert.match(state, /async hydrateActivity\(conversationIds = null, \{ render = true \} = \{\}\)/);
  assert.match(composition, /conversationList\.hydrateActivity = \(ids, options\) => conversationState\.hydrateActivity\(ids, options\)/);
  assert.match(list, /avatarSource = chat\.type === 'direct' \? peer : chat/);
  assert.match(list, /Загрузка собеседника…/);
  assert.match(repo, /conversations\.sort\(compareConversationsByActivity\)/);
  assert.match(state, /applyLatestMessage\(chat, message\)/);
});
