import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const workflow = readFileSync(new URL('../.github/workflows/finance-migration-generation.yml', import.meta.url), 'utf8');

test('staged finance SQL is converted into a CLI-generated migration, not hand-named', () => {
  assert.match(workflow,/supabase migration new finance_contracts_iteration_242/);
  assert.match(workflow,/supabase\/staged\/financial-holds-v1\.sql/);
  assert.match(workflow,/supabase\/staged\/user-currencies-v1\.sql/);
  assert.match(workflow,/supabase\/staged\/bank-contracts-v1\.sql/);
  assert.match(workflow,/steps\.migration\.outputs\.migration_path/);
});

test('existing generated migration is refreshed from staged SQL on every run', () => {
  assert.match(workflow, /Rebuild from staged sources every run/);
  assert.match(workflow, /migration=.*find supabase\/migrations/);
  assert.match(workflow, /git diff --cached --quiet/);
  assert.doesNotMatch(workflow, /migration_exists/);
});

test('generated migration must replay every repository migration locally before it is committed', () => {
  assert.match(workflow,/supabase start/);
  assert.match(workflow,/supabase db reset/);
  assert.match(workflow,/git push origin/);
  assert.doesNotMatch(workflow,/supabase db push|--linked|SUPABASE_ACCESS_TOKEN/i);
  assert.match(workflow,/supabase\/setup-cli@[a-f0-9]{40}/);
  assert.match(workflow,/actions\/checkout@[a-f0-9]{40}/);
});

test('generation is restricted to the feature branch and staged SQL changes', () => {
  assert.match(workflow,/branches:\s*\n\s*- main\s*\n\s*- finance\/iteration-242-operational-banking/);
  assert.match(workflow,/paths:[\s\S]*supabase\/staged\/bank-contracts-v1\.sql/);
  assert.match(workflow,/contents: write/);
});
