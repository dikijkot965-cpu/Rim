import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const migration = fs.readFileSync(path.join(root, 'supabase/migrations/20261230101843_rim_chat_message_soft_delete_and_immutable_fields.sql'), 'utf8');
const triggerAclMigration = fs.readFileSync(path.join(root, 'supabase/migrations/20261230130000_rim_revoke_public_chat_trigger_function_execute.sql'), 'utf8');

test('chat message deletion is an UPDATE tombstone visible to conversation Realtime subscriptions', () => {
  assert.match(migration, /ADD COLUMN IF NOT EXISTS deleted_at timestamptz/i);
  assert.match(migration, /CREATE TRIGGER zzz_rim_guard_chat_message_update BEFORE UPDATE/i);
  assert.match(migration, /NEW\.body := ''/);
  assert.match(migration, /NEW\.image_path := NULL/);
  assert.match(migration, /NEW\.sticker_id := NULL/);
  assert.match(migration, /DELETE FROM public\.chat_message_attachments WHERE message_id = NEW\.id/);
});

test('authenticated clients cannot mutate message identity, routing, timestamps or forwarding metadata', () => {
  assert.match(migration, /current_user = 'authenticated'/);
  assert.match(migration, /to_jsonb\(NEW\).*to_jsonb\(OLD\)/s);
  assert.match(migration, /GRANT UPDATE \(body, deleted_at\) ON TABLE public\.chat_messages TO authenticated/i);
  assert.match(migration, /REVOKE UPDATE ON TABLE public\.chat_messages FROM PUBLIC, anon, authenticated/i);
  assert.match(migration, /REVOKE DELETE ON TABLE public\.chat_messages FROM PUBLIC, anon, authenticated/i);
});

test('authenticated message inserts receive server timestamps and verified forwarding provenance', () => {
  assert.match(migration, /CREATE TRIGGER zzz_rim_guard_chat_message_insert BEFORE INSERT/i);
  assert.match(migration, /auth\.role\(\) = 'authenticated'/);
  assert.match(migration, /pg_trigger_depth\(\) = 1/);
  assert.match(migration, /NEW\.created_at := clock_timestamp\(\)/);
  assert.match(migration, /source_sender IS DISTINCT FROM NEW\.forwarded_from_user_id/);
  assert.match(migration, /pg_advisory_xact_lock\(hashtextextended\(auth\.uid\(\)::text \|\| ':' \|\| NEW\.conversation_id::text, 0\)\)/);
  assert.match(migration, /recent_message_count >= 12/);
  assert.match(migration, /Maximum 12 messages per 10 seconds/);
  assert.match(migration, /client_message_id = NEW\.client_message_id/);
  assert.match(migration, /Idempotent retries of an already accepted client_message_id/);
  assert.match(migration, /chat_messages_sender_conversation_created_idx/);
  assert.match(migration, /CREATE OR REPLACE FUNCTION public\.rim_e2e_request_scope_enable/);
  assert.match(migration, /'ready', v_mode = 'pending' AND v_total >= 2 AND v_total = v_ready/);
  assert.match(migration, /IF v_mode = 'off' AND v_total >= 2 AND v_ready = v_total THEN/);
  assert.match(migration, /coalesce\(c\.is_secret, false\) IS FALSE/);
  assert.match(migration, /m\.encrypted_payload IS NOT NULL OR m\.encryption_version IS NOT NULL/);
  assert.match(migration, /'activation_block_reason', v_block_reason/);
  assert.match(migration, /insufficient_members/);
});

test('SECURITY DEFINER trigger functions are not exposed as API RPCs', () => {
  assert.match(triggerAclMigration, /REVOKE ALL ON FUNCTION public\\.rim_guard_chat_message_insert\\(\\) FROM PUBLIC, anon, authenticated/i);
  assert.match(triggerAclMigration, /REVOKE ALL ON FUNCTION public\\.rim_cleanup_deleted_chat_message_attachments\\(\\) FROM PUBLIC, anon, authenticated/i);
});
