import test from 'node:test';
import assert from 'node:assert/strict';
import { E2EDiagnosticsReporter } from '../src/security/e2e/e2e-diagnostics-reporter.js';

test('automatic E2E diagnostics persist only bounded operational metadata', async () => {
  let inserted;
  const client = { from(table) { assert.equal(table, 'rim_e2e_diagnostics'); return { insert: async row => { inserted = row; return { error: null }; } }; } };
  const reporter = new E2EDiagnosticsReporter({ client, getUser: () => ({ id: 'user-1' }), now: () => 10000 });
  assert.equal(await reporter.record('runtime_ready', { status: 'success', conversationId: 'conv-1', metadata: { protocolReady: true, body: 'must-not-be-stored', state: 'relay-connected' } }), true);
  assert.equal(inserted.user_id, 'user-1');
  assert.equal(inserted.event, 'runtime_ready');
  assert.equal(inserted.status, 'ok');
  assert.equal(inserted.conversation_id, 'conv-1');
  assert.deepEqual(inserted.metadata, { protocolReady: true, state: 'relay-connected' });
  assert.equal('body' in inserted.metadata, false);
});

test('diagnostics do not write without an authenticated user', async () => {
  const reporter = new E2EDiagnosticsReporter({ client: { from() { throw new Error('should not run'); } }, getUser: () => null });
  assert.equal(await reporter.record('runtime_ready'), false);
});

test('admin diagnostics reader uses a bounded newest-first query', async () => {
  const calls = [];
  const rows = [{ id: 1, event: 'runtime_ready' }];
  const query = {
    select(fields) { calls.push(['select', fields]); return query; },
    order(column, options) { calls.push(['order', column, options]); return query; },
    limit(value) { calls.push(['limit', value]); return Promise.resolve({ data: rows, error: null }); }
  };
  const reporter = new E2EDiagnosticsReporter({ client: { from(table) { calls.push(['from', table]); return query; } }, getUser: () => ({ id: 'admin-1' }) });
  assert.deepEqual(await reporter.listRecent({ limit: 999 }), rows);
  assert.deepEqual(calls.find(call => call[0] === 'order'), ['order', 'created_at', { ascending: false }]);
  assert.deepEqual(calls.find(call => call[0] === 'limit'), ['limit', 250]);
});


test('E2E live lab events persist a correlation ID without message content', async () => {
  let inserted;
  const reporter = new E2EDiagnosticsReporter({
    client: { from: table => ({ insert: async row => { assert.equal(table, 'rim_e2e_diagnostics'); inserted = row; return { error: null }; } }) },
    getUser: () => ({ id: 'user-lab' }), now: () => 20000
  });
  assert.equal(await reporter.record('lab_test_received', {
    status: 'success', code: 'lab_test_decrypted', conversationId: 'conversation-lab', deviceId: 1,
    metadata: { runId: '12345678-1234-4234-8234-123456789abc', scopeType: 'direct', body: 'must-not-be-stored', messageContent: 'must-not-be-stored', peerId: 'peer-uuid', participantCount: 2, acceptedRecipientCount: 1 }
  }), true);
  assert.equal(inserted.event, 'lab_test_received');
  assert.equal(inserted.status, 'ok');
  assert.deepEqual(inserted.metadata, { runId: '12345678-1234-4234-8234-123456789abc', scopeType: 'direct' });
  assert.equal(inserted.conversation_id, null);
});


test('separate live E2E runs are not collapsed by the diagnostics debounce', async () => {
  const inserted = [];
  const reporter = new E2EDiagnosticsReporter({
    client: { from: () => ({ insert: async row => { inserted.push(row); return { error: null }; } }) },
    getUser: () => ({ id: 'user-lab' }), now: () => 30000
  });
  const first = await reporter.record('lab_test_started', {
    status: 'info', code: 'lab_test_started',
    metadata: { runId: '12345678-1234-4234-8234-123456789abc', scopeType: 'direct' }
  });
  const second = await reporter.record('lab_test_started', {
    status: 'info', code: 'lab_test_started',
    metadata: { runId: '22345678-1234-4234-8234-123456789abc', scopeType: 'direct' }
  });
  const duplicate = await reporter.record('lab_test_started', {
    status: 'info', code: 'lab_test_started',
    metadata: { runId: '22345678-1234-4234-8234-123456789abc', scopeType: 'direct' }
  });
  assert.equal(first, true);
  assert.equal(second, true);
  assert.equal(duplicate, false);
  assert.equal(inserted.length, 2);
});


test('E2E live lab receive events are deduplicated per device, not across a user's devices', async () => {
  const inserted = [];
  const reporter = new E2EDiagnosticsReporter({
    client: { from: table => ({ insert: async row => { assert.equal(table, 'rim_e2e_diagnostics'); inserted.push(row); return { error: null }; } }) },
    getUser: () => ({ id: 'user-multi-device' }), now: () => 30000
  });
  const metadata = { runId: '12345678-1234-4234-8234-123456789abc', scopeType: 'direct' };
  await reporter.record('lab_test_received', { status: 'success', code: 'lab_test_decrypted', deviceId: 1, metadata });
  await reporter.record('lab_test_received', { status: 'success', code: 'lab_test_decrypted', deviceId: 2, metadata });
  await reporter.record('lab_test_received', { status: 'success', code: 'lab_test_decrypted', deviceId: 2, metadata });
  assert.deepEqual(inserted.map(row => row.device_id), [1, 2]);
});
