import test from 'node:test';
import assert from 'node:assert/strict';
import { readConfig } from '../src/core/config.js';

const required = { supabaseUrl: 'https://rim.example', supabaseAnonKey: 'public-key' };

test('readConfig applies stable defaults and freezes the result', () => {
  const config = readConfig(required);
  assert.deepEqual(config, {
    ...required,
    appVersion: '2.0.0',
    requestTimeoutMs: 12000,
    pageSize: 50
  });
  assert.equal(Object.isFrozen(config), true);
});

test('readConfig clamps page size and rejects invalid numeric configuration safely', () => {
  assert.equal(readConfig({ ...required, pageSize: '5' }).pageSize, 20);
  assert.equal(readConfig({ ...required, pageSize: '500' }).pageSize, 100);
  assert.equal(readConfig({ ...required, pageSize: 'not-a-number' }).pageSize, 50);
  assert.equal(readConfig({ ...required, requestTimeoutMs: 'not-a-number' }).requestTimeoutMs, 12000);
  assert.equal(readConfig({ ...required, requestTimeoutMs: '-5' }).requestTimeoutMs, 12000);
  assert.equal(readConfig({ ...required, requestTimeoutMs: '4500' }).requestTimeoutMs, 4500);
});

test('readConfig resolves runtime window fallbacks without overriding explicit source values', () => {
  const previous = globalThis.window;
  globalThis.window = {
    RIM_CONFIG: { supabaseUrl: 'https://runtime.example', supabaseAnonKey: 'runtime-key' }
  };
  try {
    assert.equal(readConfig({}).supabaseUrl, 'https://runtime.example');
    assert.equal(readConfig({ ...required }).supabaseUrl, required.supabaseUrl);
  } finally {
    if (previous === undefined) delete globalThis.window;
    else globalThis.window = previous;
  }
});

test('readConfig fails clearly when required credentials are absent', () => {
  assert.throws(() => readConfig({}), /Missing configuration: supabaseUrl/);
});
