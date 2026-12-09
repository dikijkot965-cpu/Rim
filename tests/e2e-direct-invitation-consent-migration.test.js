import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const archivedPath = '../supabase/archive/unapplied/20261207010000_rim_e2e_direct_invitation_consent_guard.sql';
const archived = await readFile(new URL(archivedPath, import.meta.url), 'utf8');
const decision = await readFile(new URL('../docs/security/E2E_DIRECT_CHAT_NO_CONSENT_2026-12-09.md', import.meta.url), 'utf8');

test('superseded peer-consent guard remains an unapplied archive artifact', () => {
  assert.match(archived, /rim_guard_secret_direct_invitation_message/);
  assert.match(decision, /Do not apply this migration/);
  assert.match(decision, /superseded acceptance requirement/);
});

test('secret direct chat creation is not coupled to the archived invitation guard', () => {
  assert.match(decision, /creates the conversation and both membership rows atomically/);
  assert.match(decision, /must not gate E2E scope readiness/);
});
