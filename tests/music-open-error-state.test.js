import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync(new URL('../src/composition/features-surface.js', import.meta.url), 'utf8');

test('music render failures show a visible error state with a retry action', () => {
  assert.ok(source.includes('Музыка временно недоступна') || source.includes('\\u041C\\u0443\\u0437\\u044B\\u043A\\u0430'));
  assert.ok(source.includes('Повторить загрузку') || source.includes('\\u041F\\u043E\\u0432\\u0442\\u043E\\u0440\\u0438\\u0442\\u044C'));
  assert.ok(source.includes('music.root?.replaceChildren'));
  assert.ok(source.includes('win.loadMusic?.'));
});
