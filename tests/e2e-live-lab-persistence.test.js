import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseE2ELabMarker } from '../src/security/e2e/e2e-lab-marker.js';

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
  const app = readFileSync(new URL('../src/app.js', import.meta.url), 'utf8');
  assert.ok(source.includes('const startPersisted = await recordLabEvent'));
  assert.ok(source.includes('const sentPersisted = await recordLabEvent'));
  assert.ok(source.includes('const auditPersisted = startPersisted && sentPersisted'));
  assert.ok(source.includes('Состояние: Relay принял конверт, но журнал не подтвердил сохранение результата.'));
  assert.ok(source.includes('Состояние: расшифровка подтверждена, но сохранение результата не подтверждено.'));
  assert.ok(app.includes("parseE2ELabMarker(message.body || message.content || '')"));
  assert.ok(app.includes("e2eDiagnostics.record('lab_test_received'"));
  assert.ok(app.includes('rim:e2e-lab-audit-result'));
  assert.ok(source.includes('onE2ELabAuditResult'));
  assert.ok(!source.includes("recordLabEvent('lab_test_received'"));
  assert.ok(!source.includes('runtime.dispose()'));
  assert.ok(source.includes("el('button', 'Очистить журнал', 'action-btn')"));
  assert.ok(source.includes('runtime.relay?.getPreKeyInventory'));
  assert.ok(source.includes('deviceRegistered && prekeysReady'));
  assert.ok(source.includes('Полный E2E подтверждается только успешной расшифровкой на втором устройстве.'));
  assert.ok(source.includes("output.textContent = '';"), 'clear-log action must target the rendered output node');
});
