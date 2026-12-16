import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('RIN forwarding opens any selected chat and waits for its composer before filling', async () => {
  const source = await readFile(new URL('../assets/js/rim-rin-bridge.js', import.meta.url), 'utf8');
  const start = source.indexOf('function showRinForwardPicker');
  const end = source.indexOf("window.addEventListener('message'", start);
  const picker = source.slice(start, end);
  assert.match(picker, /const targets = rows\.filter\(row => row && \(row\.id \|\| row\.conversation_id\)\)/);
  assert.doesNotMatch(picker, /filter\([^)]*e2e_mode/);
  assert.match(picker, /opening = window\.openConversation\(id\)/);
  assert.match(picker, /Promise\.resolve\(opening\)/);
  assert.match(picker, /selectedId === id/);
  assert.doesNotMatch(picker, /!selectedId\s*\|\|\s*selectedId === id/);
  assert.match(picker, /input\.value = content/);
  assert.match(picker, /E2E-шифрование/);
});
