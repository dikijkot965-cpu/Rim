import test from 'node:test';
import assert from 'node:assert/strict';
import { LiteWriterWorkspace } from '../src/features/lite-writer.js';

test('dispose flushes the active document before removing the editor root', async () => {
  let saveCalls = 0;
  let removeCalls = 0;
  const workspace = new LiteWriterWorkspace({
    db: null,
    getUser: () => ({ id: 'user-1' }),
    logger: null
  });
  workspace.generation = 7;
  workspace.root = { remove() { removeCalls += 1; } };
  workspace.save = async () => { saveCalls += 1; };

  await Promise.all([workspace.dispose(), workspace.dispose()]);

  assert.equal(saveCalls, 1);
  assert.equal(removeCalls, 1);
  assert.equal(workspace.root, null);
  assert.equal(workspace.generation, 8);
  assert.equal(workspace.timer, null);
  workspace.schedule();
  assert.equal(workspace.timer, null, 'disposed workspaces must not schedule new autosaves');
});

test('dispose clears an orphaned autosave timer and waits for queued saves', async () => {
  const workspace = new LiteWriterWorkspace({
    db: null,
    getUser: () => ({ id: 'user-1' }),
    logger: null
  });
  let queueFinished = false;
  workspace.timer = setTimeout(() => {}, 60_000);
  workspace.saveChain = Promise.resolve().then(() => { queueFinished = true; });

  await workspace.dispose();

  assert.equal(queueFinished, true);
  assert.equal(workspace.timer, null);
  assert.equal(workspace.root, null);
});

test('dispose keeps the editor mounted until the final save settles', async () => {
  let finishSave;
  let removed = false;
  const workspace = new LiteWriterWorkspace({
    db: null,
    getUser: () => ({ id: 'user-1' }),
    logger: null
  });
  workspace.root = { remove() { removed = true; } };
  workspace.save = () => new Promise(resolve => { finishSave = resolve; });

  const disposal = workspace.dispose();
  assert.equal(removed, false);
  finishSave();
  await disposal;
  assert.equal(removed, true);
  assert.equal(workspace.root, null);
});

test('dispose does not persist the empty editor while the document list is still loading', async () => {
  let saveCalls = 0;
  let removeCalls = 0;
  const workspace = new LiteWriterWorkspace({
    db: null,
    getUser: () => ({ id: 'user-1' }),
    logger: null
  });
  workspace.loading = true;
  workspace.root = { remove() { removeCalls += 1; } };
  workspace.save = async () => { saveCalls += 1; };

  await workspace.dispose();

  assert.equal(saveCalls, 0, 'loading an empty shell must not create a blank document');
  assert.equal(removeCalls, 1);
  assert.equal(workspace.loading, false);
  assert.equal(workspace.root, null);
});

test('manual save is ignored until the initial document load has completed', async () => {
  let userReads = 0;
  const workspace = new LiteWriterWorkspace({
    db: null,
    getUser: () => { userReads += 1; return { id: 'user-1' }; },
    logger: null
  });
  workspace.loading = true;
  await workspace.save();
  assert.equal(userReads, 0);
});
