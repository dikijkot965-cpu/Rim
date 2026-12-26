import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('TypeScript runtime manifest contains unique source/output pairs', () => {
  const source = readFileSync(new URL('../scripts/sync-typescript-runtime.mjs', import.meta.url), 'utf8');
  const pairs = [...source.matchAll(/\['([^']+\.ts)',\s*'([^']+\.js)'\]/g)].map(match => [match[1], match[2]]);
  assert.ok(pairs.length > 0);
  assert.equal(new Set(pairs.map(([input, output]) => input)).size, pairs.length, 'duplicate TypeScript source');
  assert.equal(new Set(pairs.map(([, output]) => output)).size, pairs.length, 'duplicate generated JavaScript output');
  for (const [input, output] of pairs) assert.equal(output, input.replace(/\.ts$/, '.js'));
});
