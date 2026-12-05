import test from 'node:test';
import assert from 'node:assert/strict';
import { BlockListService } from '../src/application/block-list-service.js';

test('addByUsername rejects self-block', async () => {
  const service = new BlockListService({
    client: {
      from() {
        return {
          select() { return this; },
          eq() { return this; },
          maybeSingle: async () => ({ data: { id: 'u1', username: 'me' }, error: null })
        };
      }
    },
    getUser: () => ({ id: 'u1' })
  });
  const result = await service.addByUsername('me');
  assert.equal(result.ok, false);
});

test('remove deletes block row for current user', async () => {
  const calls = [];
  const service = new BlockListService({
    client: {
      from(table) {
        return {
          delete() {
            calls.push(['delete', table]);
            return {
              eq() {
                return {
                  eq: async () => ({ error: null })
                };
              }
            };
          },
          select() { return this; },
          order() { return this; },
          // list() after remove
          then: undefined
        };
      }
    },
    getUser: () => ({ id: 'u1' }),
    showModal: () => {},
    notify: () => {}
  });
  // monkey-patch list to avoid full open chain
  service.list = async () => ({ ok: true, value: { rows: [], profiles: {} } });
  service.open = async () => ({ ok: true, value: { rows: [], profiles: {} } });
  const result = await service.remove('u2');
  assert.equal(result.ok, true);
  assert.ok(calls.some(c => c[0] === 'delete' && c[1] === 'user_blocks'));
});

test('block-list modal uses escaped data attributes and delegated actions', async () => {
  let html = '';
  let clickHandler = null;
  let removed = null;
  let addPrompts = 0;
  let closed = 0;
  const root = { addEventListener(type, handler) { if (type === 'click') clickHandler = handler; } };
  const document = { getElementById: id => id === 'modalRoot' ? root : null };
  const service = new BlockListService({
    client: {}, getUser: () => ({ id: 'u1' }),
    showModal: value => { html = value; },
    windowRef: { document, closeModal: () => { closed += 1; } }
  });
  const hostileId = 'u2\"><img src=x>';
  service.list = async () => ({ ok: true, value: { rows: [{ blocked_id: hostileId }], profiles: { [hostileId]: { display_name: 'Test', username: 'test' } } } });
  service.remove = async id => { removed = id; return { ok: true }; };
  service.promptAdd = async () => { addPrompts += 1; };
  await service.open();
  assert.doesNotMatch(html, /\sonclick\s*=/i);
  assert.match(html, /data-rim-block-action="remove"/);
  assert.match(html, /data-user-id="u2&quot;&gt;&lt;img src=x&gt;"/);
  assert.equal(typeof clickHandler, 'function');
  const dispatch = action => clickHandler({ target: { closest: selector => selector === '[data-rim-block-action]' ? { dataset: { rimBlockAction: action, userId: hostileId } } : null } });
  dispatch('remove'); dispatch('add'); dispatch('close');
  assert.equal(removed, hostileId); assert.equal(addPrompts, 1); assert.equal(closed, 1);
});

test('block-list modal listener is bound once and released on dispose', async () => {
  let added = 0;
  let removed = 0;
  let handler = null;
  const root = {
    addEventListener(type, listener) { if (type === 'click') { added += 1; handler = listener; } },
    removeEventListener(type, listener) { if (type === 'click' && listener === handler) removed += 1; }
  };
  const service = new BlockListService({
    client: {},
    getUser: () => ({ id: 'u1' }),
    showModal: () => {},
    windowRef: { document: { getElementById: id => id === 'modalRoot' ? root : null } }
  });
  service.list = async () => ({ ok: true, value: { rows: [], profiles: {} } });
  await service.open();
  await service.open();
  assert.equal(added, 1);
  service.dispose();
  service.dispose();
  assert.equal(removed, 1);
});
