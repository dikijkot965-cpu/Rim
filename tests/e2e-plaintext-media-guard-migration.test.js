import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const migrationUrl = new URL('../supabase/archive/unapplied/20261207040000_rim_e2e_plaintext_media_guard.sql', import.meta.url);
const fixtureUrl = new URL('./sql/security-e2e-plaintext-media-guard.integration.sql', import.meta.url);
const workflowUrl = new URL('../.github/workflows/security-sql-integration.yml', import.meta.url);

test('staged E2E media guard blocks every plaintext media route server-side', async () => {
  const [migration, fixture, workflow] = await Promise.all([
    readFile(migrationUrl, 'utf8'),
    readFile(fixtureUrl, 'utf8'),
    readFile(workflowUrl, 'utf8')
  ]);

  assert.match(migration, /rim_chat_plaintext_media_scope_allowed/);
  assert.match(migration, /rim_chat_media_upload_allowed\(p_name text\)[\s\S]*?volatile/i);
  assert.match(migration, /for share/i);
  assert.match(migration, /rim_guard_encrypted_message_write/);
  assert.match(migration, /rim_guard_e2e_plaintext_attachment/);
  assert.match(migration, /rim_guard_e2e_plaintext_voice/);
  assert.match(migration, /image_path is not null/);
  assert.match(migration, /sticker_id is not null/);
  assert.match(migration, /forwarded_hide_sender/);
  assert.match(migration, /e2e_required_plaintext_media_or_metadata_rejected/);
  assert.match(migration, /e2e_plaintext_attachment_rejected/);
  assert.match(migration, /e2e_plaintext_voice_rejected/);
  const updatePolicy = migration.split('drop policy if exists chat_files_update_own_folder')[1] ?? '';
  assert.match(updatePolicy, /using[\\s\\S]*rim_chat_media_upload_allowed\\(name\\)/i);
  assert.match(updatePolicy, /with check[\\s\\S]*rim_chat_media_upload_allowed\\(name\\)/i);

  assert.match(fixture, /E2E audio upload bypassed storage guard/);
  assert.match(fixture, /attachment metadata was allowed in E2E scope/);
  assert.match(fixture, /voice metadata was allowed in E2E scope/);
  assert.match(fixture, /UPDATE policy allowed overwriting an existing E2E media object/);
  assert.match(fixture, /UPDATE WITH CHECK did not reject a move into an E2E folder/);
  assert.match(fixture, /folder without a filename must fail closed/);
  assert.match(workflow, /rim_e2e_media_guard_test/);
  assert.match(workflow, /security-e2e-plaintext-media-guard\.integration\.sql/);
});
