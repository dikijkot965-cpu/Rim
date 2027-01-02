import test from 'node:test';
import assert from 'node:assert/strict';
import { FavoritesWorkspace } from '../src/features/favorites-workspace.js';

function createWorkspace({ db = null, getUser = () => null, logger = null } = {}) {
  return new FavoritesWorkspace({ db, getUser, logger, documentRef: {}, windowRef: {} });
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

test('message deletion reports a database error without requiring a logger', async () => {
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
  await assert.doesNotReject(() => onDelete());
});
