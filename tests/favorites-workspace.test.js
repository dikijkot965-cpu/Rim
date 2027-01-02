import test from 'node:test';
import assert from 'node:assert/strict';
import { FavoritesWorkspace } from '../src/features/favorites-workspace.js';

function createWorkspace({ db = null, getUser = () => null, logger = null, writer = null, windowRef = {} } = {}) {
  return new FavoritesWorkspace({ db, getUser, logger, writer, documentRef: {}, windowRef });
}

test('favorite item IDs are escaped before entering data attributes', () => {
  const workspace = createWorkspace();
  const out = {
    innerHTML: '',
    querySelector: () => ({ addEventListener() {} }),
    querySelectorAll: () => []
  };
  const id = '" onmouseover="alert(1)';
  const row = { id, title: 'Saved', body: 'Text', created_at: '2027-01-01T00:00:00.000Z' };

  workspace.renderNotes(out, [row], 'user-1');
  assert.ok(out.innerHTML.includes('data-delete="&quot; onmouseover=&quot;alert(1)"'));
  assert.ok(!out.innerHTML.includes(`data-delete="${id}"`));

  workspace.renderMessages(out, [row], 'user-1');
  assert.ok(out.innerHTML.includes('data-delete="&quot; onmouseover=&quot;alert(1)"'));
});

test('message deletion handles database errors without requiring a logger', async () => {
  let onDelete;
  const db = {
    from() {
      return {
        delete() {
          return {
            eq() {
              return {
                eq: async () => ({ error: new Error('database unavailable') })
              };
            }
          };
        }
      };
    }
  };
  const workspace = createWorkspace({ db, getUser: () => ({ id: 'user-1' }) });
  const button = {
    dataset: { delete: 'message-1' },
    addEventListener(_event, handler) { onDelete = handler; }
  };
  const out = { innerHTML: '', querySelectorAll: () => [button] };
  workspace.renderMessages(out, [], 'user-1');

  assert.equal(typeof onDelete, 'function');
  assert.equal(await onDelete(), false);
});

test('note deletion catches rejected database operations and reports failure', async () => {
  let onDelete;
  const alerts = [];
  const db = {
    from() {
      return {
        delete() {
          return {
            eq() {
              return {
                eq: async () => { throw new Error('network unavailable'); }
              };
            }
          };
        }
      };
    }
  };
  const workspace = createWorkspace({
    db,
    getUser: () => ({ id: 'user-1' }),
    windowRef: { confirm: () => true, alert: message => alerts.push(message) }
  });
  const button = {
    dataset: { delete: 'note-1' },
    addEventListener(_event, handler) { onDelete = handler; }
  };
  const form = { addEventListener() {} };
  const out = {
    innerHTML: '',
    querySelector: () => form,
    querySelectorAll: () => [button]
  };
  workspace.renderNotes(out, [], 'user-1');

  assert.equal(await onDelete(), false);
  assert.deepEqual(alerts, ['Не удалось удалить материал.']);
});

test('saving a message catches rejected database operations', async () => {
  const alerts = [];
  const db = { from() { return { insert: async () => { throw new Error('offline'); } }; } };
  const workspace = createWorkspace({
    db,
    getUser: () => ({ id: 'user-1' }),
    windowRef: { alert: message => alerts.push(message) }
  });

  assert.equal(await workspace.saveMessage({ id: 'message-1', body: 'hello' }), false);
  assert.deepEqual(alerts, ['Не удалось сохранить сообщение.']);
});

test('Favorites launches Lite Writer through its injected route', async () => {
  let launchCount = 0;
  let clickHandler;
  let removed = false;
  const launchButton = { addEventListener(_event, handler) { clickHandler = handler; } };
  const output = { innerHTML: '', querySelector: () => launchButton };
  const root = {
    querySelector: () => output,
    querySelectorAll: () => [],
    remove() { removed = true; }
  };
  const workspace = createWorkspace({ writer: async () => { launchCount += 1; } });
  workspace.root = root;

  await workspace.openTab('writer');
  await clickHandler();

  assert.equal(launchCount, 1);
  assert.equal(removed, true);
  assert.equal(workspace.root, null);
});
