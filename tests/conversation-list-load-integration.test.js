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


test('initial chat list paints every row before peer/avatar/preview enrichment', () => {
  const list = readFileSync(join(root, 'src/application/conversation-list-controller.js'), 'utf8');
  const repo = readFileSync(join(root, 'src/infrastructure/supabase/conversation-repository.js'), 'utf8');
  const state = readFileSync(join(root, 'src/application/conversation-state-controller.js'), 'utf8');
  assert.match(repo, /last_message_at/);
  assert.match(repo, /_rimLastMessageAt: conversation\.last_message_at \|\| conversation\.created_at/);
  const paint = list.indexOf('this.paintList();');
  const peerResolution = list.indexOf('this.resolveDirectPeers(result.value, userId, renderToken)');
  const awaitedPeerResolution = list.indexOf('await this.resolveDirectPeers(result.value, userId, renderToken)');
  const awaitedHydration = list.indexOf('await this.hydrateActivity()');
  const backgroundHydration = list.indexOf('void Promise.resolve(this.hydrateActivity())', paint);
  assert.ok(paint >= 0 && peerResolution > paint, 'all conversation rows paint before peer enrichment starts');
  assert.equal(awaitedPeerResolution, -1, 'initial paint must not wait for peer/avatar enrichment');
  assert.equal(awaitedHydration, -1, 'initial paint must never await activity hydration');
  assert.ok(backgroundHydration > paint, 'preview hydration must start after first paint');
  assert.match(list, /Загрузка собеседника…/, 'unresolved direct chats must not display a misleading generic title');
  assert.match(repo, /conversations\.sort\(compareConversationsByActivity\)/);
  assert.match(state, /applyLatestMessage\(chat, message\)/);
});
