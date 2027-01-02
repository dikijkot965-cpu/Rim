import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
test('message timeline surface passes getConversation to controller', () => {
  const surface = readFileSync(join(root, 'src/composition/message-timeline-surface.js'), 'utf8');
  assert.match(surface, /getConversation:\s*getActiveConversation/);
});


test('a stale timeline generation cannot leave the conversation loading placeholder permanently', () => {
  const surface = readFileSync(join(root, 'src/composition/message-timeline-surface.js'), 'utf8').replace(/\\u([0-9a-f]{4})/gi, (_match, code) => String.fromCharCode(Number.parseInt(code, 16)));
  assert.match(surface, /activeTimelineLoadSequence/);
  assert.match(surface, /const isCurrent = \(\) => sequence === activeTimelineLoadSequence/);
  assert.match(surface, /if \(currentNode\?\.querySelector\?\.\((['"])\.rim-msg-loading\1\)\) \{\s*await timeline\.render\(\);/);
  assert.match(surface, /История обновляется/);
  assert.match(surface, /if \(rows === (?:undefined|void 0) && isCurrent\(\)\) \{[\s\S]*?rows = await timeline\.loadLatest\(\);/);
});
