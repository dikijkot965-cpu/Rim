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
