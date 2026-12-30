import test from 'node:test';
import assert from 'node:assert/strict';
import { ForwardMessageService } from '../src/application/forward-message-service.js';

test('forward copies image, attachment_path and attachment rows with cleanup list', async () => {
  const storageCopies = [];
  const attachmentInserts = [];
  let messageInserted = false;

  const client = {
    from(table) {
      if (table === 'conversation_members') {
        return {
          select() { return this; },
          eq() { return this; },
          maybeSingle: async () => ({ data: { conversation_id: 't1' }, error: null })
        };
      }
      if (table === 'conversations') {
        return { select() { return this; }, eq() { return this; }, maybeSingle: async () => ({ data: { id: 't1', type: 'direct' }, error: null }) };
      }
      if (table === 'chat_messages') {
        return {
          insert(payload) {
            messageInserted = true;
            assert.ok(payload.image_path || payload.attachment_path);
            return {
              select() {
                return {
                  single: async () => ({ data: { id: 'new-1', conversation_id: 't1' }, error: null })
                };
              }
            };
          }
        };
      }
      if (table === 'chat_message_attachments') {
        return {
          select() {
            return {
              eq: async () => ({
                data: [{
                  storage_path: 'src/a.bin',
                  file_name: 'a.bin',
                  mime_type: 'application/octet-stream',
                  media_kind: 'file',
                  byte_size: 10,
                  duration_seconds: null,
                  width: null,
                  height: null
                }],
                error: null
              })
            };
          },
          insert: async (row) => {
            attachmentInserts.push(row);
            return { data: row, error: null };
          }
        };
      }
      throw new Error('unexpected table ' + table);
    },
    storage: {
      from() {
        return {
          copy: async (from, to) => {
            storageCopies.push([from, to]);
            return { error: null };
          },
          remove: async () => ({ error: null })
        };
      }
    }
  };

  // Fix attachments select chain: service uses .select('*').eq('message_id', source.id)
  client.from = (table) => {
    if (table === 'conversation_members') {
      return {
        select() { return this; },
        eq() { return this; },
        maybeSingle: async () => ({ data: { conversation_id: 't1' }, error: null })
      };
    }
    if (table === 'conversations') return { select() { return this; }, eq() { return this; }, maybeSingle: async () => ({ data: { id: 't1', type: 'direct', is_private: false }, error: null }) };
    if (table === 'chat_messages') {
      return {
        insert(payload) {
          messageInserted = !!payload;
          return {
            select() {
              return {
                single: async () => ({ data: { id: 'new-1', conversation_id: 't1' }, error: null })
              };
            }
          };
        }
      };
    }
    if (table === 'chat_message_attachments') {
      return {
        select() {
          return {
            eq(_col, _id) {
              return Promise.resolve({
                data: [{
                  storage_path: 'src/a.bin',
                  file_name: 'a.bin',
                  mime_type: 'application/octet-stream',
                  media_kind: 'file',
                  byte_size: 10
                }],
                error: null
              });
            }
          };
        },
        insert(row) {
          attachmentInserts.push(row);
          return Promise.resolve({ data: row, error: null });
        }
      };
    }
    throw new Error('unexpected table ' + table);
  };

  const service = new ForwardMessageService({
    client,
    e2eScopeRepository: { getScope: async () => ({ ok: true, value: { enabled: false } }) },
    getUser: () => ({ id: 'u1' }),
    getMessages: () => ([{
      id: 'm1',
      sender_id: 'u2',
      body: 'hi',
      image_path: 'src/img.png',
      attachment_path: 'src/file.bin',
      attachment_name: 'file.bin',
      attachment_mime_type: 'application/octet-stream'
    }]),
    getConversations: () => ([{ id: 't1', type: 'direct', title: 'Peer' }]),
    getActiveConversation: () => ({ id: 'c0', type: 'direct' }),
    notify: () => {},
    closeModal: () => {},
    reloadMessages: async () => {}
  });

  const result = await service.forward('m1', 't1', false);
  if (!result.ok) {
    assert.fail(String(result.error?.message || result.error));
  }
  assert.equal(messageInserted, true);
  assert.ok(storageCopies.length >= 2, `copies=${storageCopies.length}`);
  assert.ok(attachmentInserts.length >= 1, 'attachment meta inserted');
});

test('forward refuses a target conversation that requires E2E before copying attachments or inserting', async () => {
  let copied = 0;
  let inserted = 0;
  const client = {
    from(table) {
      if (table === 'conversation_members') return { select() { return this; }, eq() { return this; }, maybeSingle: async () => ({ data: { conversation_id: 'target' }, error: null }) };
      if (table === 'conversations') return { select() { return this; }, eq() { return this; }, maybeSingle: async () => ({ data: { id: 'target', type: 'direct' }, error: null }) };
      if (table === 'chat_messages') return { insert() { inserted++; } };
      throw new Error(`unexpected table ${table}`);
    },
    storage: { from() { return { copy: async () => { copied++; return { error: null }; }, remove: async () => ({ error: null }) }; } }
  };
  const service = new ForwardMessageService({
    client,
    e2eScopeRepository: { getScope: async input => ({ ok: true, value: { enabled: input.id === 'target' } }) },
    getUser: () => ({ id: 'u1' }),
    getMessages: () => [{ id: 'source', sender_id: 'u2', body: 'private text', image_path: 'private.png' }],
    getActiveConversation: () => ({ id: 'source-chat', type: 'direct' }),
    notify: () => {}
  });
  const result = await service.forward('source', 'target');
  assert.equal(result.ok, false);
  assert.match(result.error.message, /требует E2E/i);
  assert.equal(copied, 0);
  assert.equal(inserted, 0);
});


test('forward rolls back the inserted message and copied files when attachment metadata cannot be read', async () => {
  let messageTombstoned = false;
  const copiedPaths = [];
  let removedPaths = [];
  const client = {
    from(table) {
      if (table === 'conversation_members') {
        return { select() { return this; }, eq() { return this; }, maybeSingle: async () => ({ data: { conversation_id: 'target' }, error: null }) };
      }
      if (table === 'conversations') {
        return { select() { return this; }, eq() { return this; }, maybeSingle: async () => ({ data: { id: 'target', type: 'direct', is_private: false }, error: null }) };
      }
      if (table === 'chat_messages') {
        return {
          insert() {
            return { select() { return { single: async () => ({ data: { id: 'forwarded-message', conversation_id: 'target' }, error: null }) }; } };
          },
          update(values) {
            assert.ok(values.deleted_at);
            const builder = {
              eq() { return builder; },
              select() {
                return {
                  maybeSingle: async () => {
                    messageTombstoned = true;
                    return { data: { id: 'forwarded-message', deleted_at: values.deleted_at }, error: null };
                  }
                };
              }
            };
            return builder;
          }
        };
      }
      if (table === 'chat_message_attachments') {
        return {
          select() {
            return { eq: async () => ({ data: null, error: new Error('attachment metadata unavailable') }) };
          }
        };
      }
      throw new Error('unexpected table ' + table);
    },
    storage: {
      from() {
        return {
          copy: async (_source, destination) => { copiedPaths.push(destination); return { error: null }; },
          remove: async paths => { removedPaths = [...paths]; return { error: null }; }
        };
      }
    }
  };
  const service = new ForwardMessageService({
    client,
    e2eScopeRepository: { getScope: async () => ({ ok: true, value: { enabled: false } }) },
    getUser: () => ({ id: 'u1' }),
    getMessages: () => [{ id: 'source', sender_id: 'u2', body: 'hello', image_path: 'source/image.png' }],
    getActiveConversation: () => ({ id: 'source-chat', type: 'direct' }),
    notify: () => {}
  });

  const result = await service.forward('source', 'target');
  assert.equal(result.ok, false);
  assert.match(result.error.message, /attachment metadata unavailable/);
  assert.equal(messageTombstoned, true, 'partially created message must be tombstoned');
  assert.equal(copiedPaths.length, 1);
  assert.deepEqual(removedPaths, copiedPaths, 'copied storage objects must be removed after message rollback');
});


test('forward does not remove copied files when rollback delete affects zero rows', async () => {
  let rollbackAttempted = false;
  let removedPaths = [];
  const copiedPaths = [];
  const logs = [];
  const client = {
    from(table) {
      if (table === 'conversation_members') {
        return { select() { return this; }, eq() { return this; }, maybeSingle: async () => ({ data: { conversation_id: 'target' }, error: null }) };
      }
      if (table === 'conversations') {
        return { select() { return this; }, eq() { return this; }, maybeSingle: async () => ({ data: { id: 'target', type: 'direct', is_private: false } , error: null }) };
      }
      if (table === 'chat_messages') {
        return {
          insert() {
            return { select() { return { single: async () => ({ data: { id: 'forwarded-message', conversation_id: 'target' }, error: null }) }; } };
          },
          update(values) {
            assert.ok(values.deleted_at);
            const builder = {
              eq() { return builder; },
              select() {
                return {
                  maybeSingle: async () => {
                    rollbackAttempted = true;
                    return { data: null, error: null };
                  }
                };
              }
            };
            return builder;
          }
        };
      }
      if (table === 'chat_message_attachments') {
        return {
          select() {
            return { eq: async () => ({ data: null, error: new Error('attachment metadata unavailable') }) };
          }
        };
      }
      throw new Error('unexpected table ' + table);
    },
    storage: {
      from() {
        return {
          copy: async (_source, destination) => { copiedPaths.push(destination); return { error: null }; },
          remove: async paths => { removedPaths = [...paths]; return { error: null }; }
        };
      }
    }
  };
  const service = new ForwardMessageService({
    client,
    e2eScopeRepository: { getScope: async () => ({ ok: true, value: { enabled: false } }) },
    getUser: () => ({ id: 'u1' }),
    getMessages: () => [{ id: 'source', sender_id: 'u2', body: 'hello', image_path: 'source/image.png' }],
    getActiveConversation: () => ({ id: 'source-chat', type: 'direct' }),
    notify: () => {},
    logger: { error: (event, details) => logs.push({ event, details }) }
  });

  const result = await service.forward('source', 'target');
  assert.equal(result.ok, false);
  assert.match(result.error.message, /attachment metadata unavailable/);
  assert.equal(rollbackAttempted, true, 'tombstone rollback must be attempted');
  assert.equal(copiedPaths.length, 1);
  assert.deepEqual(removedPaths, [], 'storage cleanup must not run when message deletion is not confirmed');
  assert.ok(logs.some(entry => entry.event === 'message.forward.rollback.failed'));
});
