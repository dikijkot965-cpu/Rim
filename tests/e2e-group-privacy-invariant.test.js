import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const migrationPath = new URL(
  '../supabase/migrations/20261207020000_rim_e2e_group_privacy_invariant.sql',
  import.meta.url
);
const fixturePath = new URL(
  './sql/security-e2e-group-privacy-invariant.integration.sql',
  import.meta.url
);
const workflowPath = new URL(
  '../.github/workflows/security-sql-integration.yml',
  import.meta.url
);

test('pending and required E2E groups cannot be made public', async () => {
  const [sql, fixture, workflow] = await Promise.all([
    readFile(migrationPath, 'utf8'),
    readFile(fixturePath, 'utf8'),
    readFile(workflowPath, 'utf8')
  ]);
  assert.match(sql, /new\.type = 'group'/);
  assert.match(sql, /new\.is_private is not true/);
  assert.match(sql, /coalesce\(new\.e2e_mode, 'off'\) in \('pending', 'required'\)/);
  assert.match(sql, /e2e_groups_must_remain_private/);
});

test('same-statement E2E downgrade cannot be combined with public visibility or type change', async () => {
  const sql = await readFile(migrationPath, 'utf8');
  assert.match(sql, /old\.type = 'group'/);
  assert.match(sql, /coalesce\(old\.e2e_mode, 'off'\) in \('pending', 'required'\)/);
  assert.match(sql, /new\.type is distinct from 'group'/);
  assert.match(sql, /v_was_e2e/);
  assert.match(sql, /tg_op = 'UPDATE'/);
});

test('privacy invariant runs for inserts and every relevant update column', async () => {
  const [sql, fixture, workflow] = await Promise.all([
    readFile(migrationPath, 'utf8'),
    readFile(fixturePath, 'utf8'),
    readFile(workflowPath, 'utf8')
  ]);
  assert.match(sql, /before insert or update of type, is_private, e2e_mode\s+on public\.conversations/i);
  assert.match(sql, /create or replace function private\.rim_guard_e2e_group_privacy/i);
  assert.match(fixture, /public pending E2E group creation was allowed/);
  assert.match(fixture, /pending E2E group could be made public/);
  assert.match(fixture, /required E2E group could be made public/);
  assert.match(fixture, /same-statement E2E downgrade plus public visibility was allowed/);
  assert.match(fixture, /explicit two-step E2E opt-out did not complete/);
  assert.match(workflow, /security-e2e-group-privacy-invariant\.integration\.sql/);
});

test('staged privacy guard changes no grants or existing group data', async () => {
  const sql = await readFile(migrationPath, 'utf8');
  assert.doesNotMatch(sql, /^\s*(?:grant|revoke)\b/im);
  assert.doesNotMatch(sql, /\b(?:update public\.conversations|delete from public\.conversations|truncate|drop table)\b/i);
});
