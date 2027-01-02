import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

test('app owns conversation shell after open', () => {
  const app = readFileSync(join(root, 'src/app.js'), 'utf8');
  const session = readFileSync(join(root, 'src/composition/conversation-session-surface.js'), 'utf8');
  assert.match(app, /bindConversationSessionSurface/);
  assert.match(session, /ConversationShellController/);
  assert.match(session, /bindGlobal\(["']__RIM_CONVERSATION_SHELL_OWNED["'], true\)/);
  assert.match(app, /bindConversationOpenSurface/);
  const openSurface = readFileSync(join(root, 'src/composition/conversation-open-surface.js'), 'utf8');
  const openService = readFileSync(join(root, 'src/application/conversation-open-service.js'), 'utf8');
  assert.ok(openService.includes('applyAfterSelection(chat'));
  assert.ok(openService.includes('renderList: false'));
  assert.equal(openSurface.includes('applyAfterSelection(activeAfterOpen'), false);
  assert.match(app, /4\.1\.8-iteration\.163/);
});

test('legacy group settings button is gated when shell is owned', () => {
  const legacy = readFileSync(join(root, 'assets/js/legacy/24-rim-architecture-rebuild-2026-11-05.js'), 'utf8');
  assert.match(legacy, /__RIM_CONVERSATION_SHELL_OWNED/);
});

test('back-to-list invalidates pending navigation and resets timeline for same-chat reopen', () => {
  const openSurface = readFileSync(join(root, 'src/composition/conversation-open-surface.js'), 'utf8');
  const timeline = readFileSync(join(root, 'src/composition/message-timeline-surface.js'), 'utf8');
  const service = readFileSync(join(root, 'src/application/conversation-open-service.js'), 'utf8');
  assert.match(openSurface, /conversationOpen\.invalidate\(\)/);
  assert.match(openSurface, /conversationNavigation\.invalidate\(\)/);
  assert.match(openSurface, /rimResetConversationTimeline/);
  assert.match(timeline, /bindGlobal\(['"]rimResetConversationTimeline['"], resetConversationTimeline\)/);
  assert.match(service, /await this\.subscribeMessages\?\.\(\{ force: true \}\)/);
  assert.match(timeline, /expectedConversationId = null/);
});
