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


test('initial chat list waits for last-message activity hydration before first paint', () => {
  const list = readFileSync(join(root, 'src/application/conversation-list-controller.js'), 'utf8');
  const session = readFileSync(join(root, 'src/composition/conversation-session-surface.js'), 'utf8');
  const hydration = list.indexOf('await this.hydrateActivity()');
  const firstPaint = list.indexOf('this.paintList();', hydration);
  assert.ok(hydration >= 0, 'load must await activity hydration');
  assert.ok(firstPaint > hydration, 'first paint must follow activity hydration');
  assert.match(session, /conversationList\.hydrateActivity\s*=\s*ids\s*=>\s*conversationState\.hydrateActivity\(ids\)/);
});
