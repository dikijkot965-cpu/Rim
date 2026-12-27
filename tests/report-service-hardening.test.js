import test from 'node:test';
import assert from 'node:assert/strict';
import { ReportService } from '../src/application/report-service.js';

function documentWith(values = {}) {
  const root = {
    listeners: new Set(),
    addEventListener(type, handler) { if (type === 'click') this.listeners.add(handler); },
    removeEventListener(type, handler) { if (type === 'click') this.listeners.delete(handler); }
  };
  return {
    root,
    getElementById(id) {
      if (id === 'modalRoot') return root;
      return values[id] ?? null;
    }
  };
}

function reportClient({ target = { id: 'target-1' }, targetError = null, insertError = null } = {}) {
  const inserts = [];
  return {
    inserts,
    from(table) {
      if (table === 'profiles') return {
        select() { return this; },
        eq() { return this; },
        maybeSingle: async () => ({ data: target, error: targetError })
      };
      return { insert: async payload => { inserts.push(payload); return { error: insertError }; } };
    }
  };
}

test('report modal replaces its delegated listener and disposal removes it', () => {
  const doc = documentWith();
  const service = new ReportService({ client: {}, getUser: () => ({ id: 'reporter-1' }), documentRef: doc, showModal: () => {} });
  service.openForm();
  assert.equal(doc.root.listeners.size, 1);
  service.openForm({ username: '@someone' });
  assert.equal(doc.root.listeners.size, 1);
  service.dispose();
  assert.equal(doc.root.listeners.size, 0);
});

test('direct account reports reject self-targeting before insertion', async () => {
  const client = reportClient({ target: { id: 'reporter-1' } });
  const doc = documentWith({
    reportUsername: { value: 'reporter' },
    reportReason: { value: 'spam' },
    reportDetails: { value: 'Проверка жалобы.' }
  });
  const service = new ReportService({ client, getUser: () => ({ id: 'reporter-1' }), documentRef: doc });
  const result = await service.submitFromDom();
  assert.equal(result.ok, false);
  assert.match(result.error.message, /собственный аккаунт/i);
  assert.equal(client.inserts.length, 0);
});

test('structured reports require a valid type, reason and target identifier', async () => {
  const client = reportClient();
  const service = new ReportService({ client, getUser: () => ({ id: 'reporter-1' }) });
  assert.equal((await service.submitStructured({ type: 'message', details: 'details', reason: 'spam' })).ok, false);
  assert.equal((await service.submitStructured({ type: 'message', messageId: 'm1', details: 'details', reason: 'invalid' })).ok, false);
  assert.equal((await service.submitStructured({ type: 'unknown', messageId: 'm1', details: 'details', reason: 'spam' })).ok, false);
  assert.equal(client.inserts.length, 0);
});

test('structured channel report persists a typed target and valid reason', async () => {
  const client = reportClient();
  const service = new ReportService({ client, getUser: () => ({ id: 'reporter-1' }) });
  const result = await service.submitStructured({ type: 'channel', channelId: 'channel-1', details: 'Недопустимый материал.', reason: 'inappropriate' });
  assert.equal(result.ok, true);
  assert.equal(client.inserts.length, 1);
  assert.equal(client.inserts[0].report_type, 'channel');
  assert.equal(client.inserts[0].reported_channel_id, 'channel-1');
  assert.equal(client.inserts[0].message_id, null);
});

test('database exceptions are normalized to Result failures', async () => {
  const client = { from() { throw new Error('network unavailable'); } };
  const service = new ReportService({ client, getUser: () => ({ id: 'reporter-1' }) });
  const result = await service.submitStructured({ type: 'message', messageId: 'm1', details: 'Details', reason: 'spam' });
  assert.equal(result.ok, false);
  assert.match(result.error.message, /network unavailable/);
});
