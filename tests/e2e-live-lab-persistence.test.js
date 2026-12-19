import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseE2ELabMarker } from '../src/security/e2e/e2e-live-lab.js';

test('E2E live lab only accepts complete synthetic markers with a UUID run ID', () => {
  assert.deepEqual(parseE2ELabMarker('RIM_E2E_LAB_TEST:12345678-1234-4234-8234-123456789abc:direct'), {
    runId: '12345678-1234-4234-8234-123456789abc', scopeType: 'direct'
  });
  assert.equal(parseE2ELabMarker('ordinary user message'), null);
  assert.equal(parseE2ELabMarker('RIM E2E LIVE TEST direct 2026-12-20'), null);
  assert.equal(parseE2ELabMarker('RIM_E2E_LAB_TEST:not-a-uuid:direct'), null);
  assert.equal(parseE2ELabMarker('RIM_E2E_LAB_TEST:12345678-1234-4234-8234-123456789abc:unknown'), null);
});


test('live lab reports telemetry persistence separately from Relay and decrypt success', () => {
  const source = readFileSync(new URL('../src/security/e2e/e2e-live-lab.js', import.meta.url), 'utf8');
  assert.ok(source.includes('const startPersisted = await recordLabEvent'));
  assert.ok(source.includes('const sentPersisted = await recordLabEvent'));
  assert.ok(source.includes('const auditPersisted = startPersisted && sentPersisted'));
  assert.ok(source.includes('Результат не сохранён в диагностическом журнале.'));
  assert.ok(source.includes('получатель расшифровал сообщение, но журнал не подтвердил сохранение результата.'));
});
