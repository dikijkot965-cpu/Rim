import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('RIN UI sends storage mode and only sends server conversation IDs for server history', async () => {
  const worker = await readFile(new URL('../cloudflare-workers/rin-ai/worker.js', import.meta.url), 'utf8');
  assert.match(worker, /api\('feedback_submit',\{storage_mode:state\.mode/);
  assert.match(worker, /conversation_id:state\.mode==='server'\?state\.activeId:null/);
  assert.match(worker, /result\?\.saved!==true/);
});
