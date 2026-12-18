import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { assertUpdatePayloadSize, createOperationTracker, getNextBotCursor, isRuntimeReady, normalizeBotCommands } from '../bot-runtime/worker-utils.mjs';

const read = path => fs.readFileSync(new URL(path, import.meta.url), 'utf8');

test('custom bot command lists are normalized, bounded and reject duplicates', () => {
  assert.deepEqual(normalizeBotCommands([{ command: 'Help', description: ' Help ' }]), [
    { command: 'help', description: 'Help' }
  ]);
  assert.equal(normalizeBotCommands([{ command: 'help', description: 'A' }, { command: 'help', description: 'B' }]), null);
  assert.equal(normalizeBotCommands([{ command: 'не-валидно', description: 'A' }]), null);
  assert.equal(normalizeBotCommands(new Array(101).fill({ command: 'help', description: 'A' })), null);
});

test('bot update payloads are bounded before crossing into an isolate', () => {
  assert.ok(assertUpdatePayloadSize({ message: { text: 'hello' } }) > 0);
  assert.throws(() => assertUpdatePayloadSize({ text: 'x'.repeat(1024) }, 100), /payload limit/);
  const circular = {};
  circular.self = circular;
  assert.throws(() => assertUpdatePayloadSize(circular), /serializable/);
});

test('bot pagination resets after a short final page without mixing wrapped rows', () => {
  assert.equal(getNextBotCursor([{ id: 'b1' }, { id: 'b2' }], 8), null);
  assert.equal(getNextBotCursor(Array.from({ length: 8 }, (_, index) => ({ id: 'b' + (index + 1) })), 8), 'b8');
  assert.equal(getNextBotCursor([], 8), null);
  assert.equal(getNextBotCursor([{ id: 'b1' }], 0), null);
});

test('runtime uses leased queue claims, bounded retries and graceful shutdown', () => {
  const runtime = read('../bot-runtime/server.mjs');
  const migration = read('../supabase/migrations/20261218113046_rim_bot_runtime_delivery_hardening.sql');
  assert.match(runtime, /rim_bot_claim_updates/);
  assert.match(runtime, /rim_bot_finish_update/);
  assert.match(runtime, /createOperationTracker/);
  assert.match(runtime, /await operationTracker\.drain\(\)/);
  assert.match(runtime, /executionAndBridgeOperations/);
  assert.match(runtime, /claimRuntimeLease/);
  assert.match(runtime, /lastBotCursor/);
  assert.match(runtime, /getNextBotCursor\(bots, maxBotsPerTick\)/);
  assert.doesNotMatch(runtime, /mergeBotPages/);
  assert.match(runtime, /cleanupRuntimeInstances/);
  assert.match(runtime, /process\.once\('SIGTERM'/);
  assert.match(runtime, /let activeTickPromise = null/);
  assert.match(runtime, /let shuttingDown = false/);
  assert.match(runtime, /await closeHttpServer\(\)/);
  assert.match(runtime, /Promise\.race\(/);
  assert.match(runtime, /server\.closeIdleConnections/);
  assert.match(runtime, /server\.closeAllConnections/);
  assert.match(runtime, /runtime-shutdown-tick-timeout/);
  assert.doesNotMatch(runtime, /consumed_at/);
  assert.match(migration, /FOR UPDATE SKIP LOCKED/i);
  assert.match(migration, /dead_lettered_at/);
  assert.match(migration, /bot_e2e_scope_forbidden/);
  assert.ok(migration.includes('coalesce(c.is_secret, false) is false'));
});

test('root verification includes the isolated bot runtime syntax check', () => {
  const packageJson = JSON.parse(read('../package.json'));
  assert.equal(packageJson.scripts['check:bot-runtime'], 'npm --prefix bot-runtime run check');
  assert.match(packageJson.scripts.verify, /npm run check:bot-runtime/);
});

test('runtime documentation does not claim that a host is already deployed', () => {
  const readme = read('../bot-runtime/README.md');
  assert.match(readme, /No hosting provider has been purchased or provisioned/i);
  assert.match(readme, /at-least-once/i);
});

test('runtime readiness requires a recent successful database poll', () => {
  assert.equal(isRuntimeReady(1000, 1000, 60_000), true);
  assert.equal(isRuntimeReady(1000, 61_000, 60_000), true);
  assert.equal(isRuntimeReady(1000, 61_001, 60_000), false);
  assert.equal(isRuntimeReady(0, 1000, 60_000), false);
  assert.equal(isRuntimeReady(Number.NaN, 1000, 60_000), false);
  assert.equal(isRuntimeReady(2000, 1000, 60_000), false);
});

test('runtime waits for fire-and-forget bridge operations before acknowledging an update', async () => {
  const tracker = createOperationTracker();
  const events = [];
  tracker.track(async () => {
    await Promise.resolve();
    events.push('first');
    tracker.track(async () => { events.push('nested'); });
  });
  tracker.track(async () => { events.push('second'); });
  await tracker.drain();
  assert.deepEqual(events.sort(), ['first', 'nested', 'second']);

  const failed = createOperationTracker();
  failed.track(async () => { throw new Error('bridge failed'); });
  await assert.rejects(failed.drain(), /bridge failed/);
});
