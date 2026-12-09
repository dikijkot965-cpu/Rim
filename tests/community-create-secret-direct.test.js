import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const source = await readFile(new URL('../src/composition/community-creation-surface.js', import.meta.url), 'utf8');

test('create menu offers secret direct chats alongside groups and channels', () => {
  assert.match(source, /data-rim-community-secret-direct/);
  assert.match(source, /newSecretDirectChat/);
  assert.match(source, /без подтверждения собеседника/);
});
