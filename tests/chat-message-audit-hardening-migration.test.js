import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const migration = fs.readFileSync(path.join(root, 'supabase/migrations/20270102051959_rim_chat_tombstone_constraint_and_media_namespace.sql'), 'utf8');

test('message tombstones satisfy the legacy non-empty constraint without weakening live-message validation', () => {
  assert.match(migration, /DROP CONSTRAINT IF EXISTS message_not_empty/i);
  assert.match(migration, /ADD CONSTRAINT message_not_empty CHECK/i);
  assert.match(migration, /deleted_at IS NOT NULL/i);
  assert.match(migration, /NULLIF\(BTRIM\(body\), ''\) IS NOT NULL/i);
  assert.match(migration, /image_path IS NOT NULL/i);
  assert.match(migration, /sticker_id IS NOT NULL/i);
});

test('chat media read policies require the object path to belong to the message sender and conversation', () => {
  assert.match(migration, /a\.storage_path LIKE m\.sender_id::text \|\| '\/' \|\| m\.conversation_id::text \|\| '\/%'/);
  assert.match(migration, /m\.image_path LIKE m\.sender_id::text \|\| '\/' \|\| m\.conversation_id::text \|\| '\/%'/);
  assert.match(migration, /m\.deleted_at IS NULL/);
  assert.match(migration, /public\.app_is_conversation_member\(m\.conversation_id\)/);
});
