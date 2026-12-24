import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const script = await readFile(new URL('../tests/sql/bank-contracts-concurrency.integration.sh', import.meta.url), 'utf8');
const workflow = await readFile(new URL('../.github/workflows/financial-ledger-integration.yml', import.meta.url), 'utf8');

test('bank contract CI races same-key retries and distinct-key deposits through separate PostgreSQL sessions', () => {
  assert.match(script, /run_deposit "concurrent-same-key-0001".*&/);
  assert.match(script, /run_deposit "concurrent-distinct-key-a-0001".*&/);
  assert.match(script, /run_deposit "concurrent-distinct-key-b-0001".*&/);
  assert.match(script, /run_deposit "concurrent-same-key-0001" 999/);
  assert.match(script, /idempotency_key_payload_mismatch/);
  assert.match(script, /pg_sleep\(1\.2\)/);
  assert.match(script, /insufficient_available_balance/);
  assert.match(script, /v_contracts<>2/);
  assert.match(script, /v_transactions<>2/);
  assert.match(script, /v_balance<>0/);
  assert.match(workflow, /Exercise bank deposit idempotency and double-spend protection with concurrent PostgreSQL sessions/);
  assert.match(workflow, /bank-contracts-concurrency\.integration\.sh/);
});
