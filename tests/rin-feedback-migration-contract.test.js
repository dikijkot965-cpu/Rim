import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const migration = await readFile(
  new URL('../supabase/migrations/20261209064722_rim_rin_personality_feedback.sql', import.meta.url),
  'utf8'
);
const edgeFunction = await readFile(
  new URL('../supabase/functions/rim-rin/index.ts', import.meta.url),
  'utf8'
);
const feedbackHandler = await readFile(
  new URL('../supabase/functions/rim-rin/feedback.js', import.meta.url),
  'utf8'
);

test('RIN feedback migration preserves the production table contract', () => {
  assert.match(migration, /create table public\.rim_rin_feedback/i);
  assert.match(migration, /rating smallint not null/i);
  assert.match(migration, /rating = any \(array\[-1, 1\]\)/i);
  assert.match(migration, /length\(reason\) <= 500/i);
  assert.match(migration, /length\(response_excerpt\) <= 3000/i);
  assert.match(migration, /references auth\.users\(id\) on delete cascade/i);
  assert.match(migration, /unique \(user_id, message_id\)/i);
  assert.match(migration, /rim_rin_feedback_created_idx/i);
});

test('RIN feedback remains RLS-enabled and inaccessible to direct API roles', () => {
  assert.match(migration, /enable row level security/i);
  assert.match(migration, /revoke all on table public\.rim_rin_feedback from public, anon, authenticated/i);
  assert.match(migration, /grant all privileges on table public\.rim_rin_feedback to service_role/i);
  assert.doesNotMatch(migration, /create policy/i);
});

test('RIN feedback writes are account-bound, idempotent and validate negative feedback', () => {
  assert.match(edgeFunction, /if \(action === "feedback_submit"\)/);
  assert.match(feedbackHandler, /user_id: actorId/);
  assert.match(feedbackHandler, /if \(rating === -1 && !reason\) throw new Error\("feedback_reason_required"\)/);
  assert.match(feedbackHandler, /onConflict: "user_id,message_id"/);
  assert.match(edgeFunction, /if \(action === "admin_list_feedback"\)[\s\S]*?isSuperadmin\(actor\.id\)/);
});
