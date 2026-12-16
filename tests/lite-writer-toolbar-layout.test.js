import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('Lite Writer actions are grouped in a predictable workflow order', async () => {
  const source = await readFile(new URL('../src/features/lite-writer.js', import.meta.url), 'utf8');
  const header = source.slice(source.indexOf('<header class="rim-workspace-head">'), source.indexOf('</header>', source.indexOf('<header class="rim-workspace-head">')));
  const order = ['data-back', 'data-docs', 'data-new-section', 'data-new>', 'data-save', 'data-tools'];
  let cursor = -1;
  for (const token of order) {
    const next = header.indexOf(token);
    assert.ok(next > cursor, token + ' should follow the previous action');
    cursor = next;
  }
  assert.match(header, /rim-writer-head-leading/);
  assert.match(header, /rim-writer-head-actions/);
  assert.match(source, /grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/);
});
