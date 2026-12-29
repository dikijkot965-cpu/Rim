import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('conversation session composition preserves ordered controller wiring and cleanup ownership', async () => {
  const source = await readFile(new URL('../src/composition/conversation-session-surface.ts', import.meta.url), 'utf8');
  assert.ok(source.indexOf('new ConversationListController') < source.indexOf('new ConversationStateController'));
  assert.ok(source.indexOf('new ConversationStateController') < source.indexOf('new ConversationShellController'));
  assert.ok(source.indexOf('new ConversationShellController') < source.indexOf('new ProfileRealtimeController'));
  assert.match(source, /conversationList\.hydrateActivity = \(ids, options\) => conversationState\.hydrateActivity\(ids, options\)/);
  assert.match(source, /unsubscribeProfileAuth/);
  assert.match(source, /profileRealtime\.dispose\(\)/);
});
