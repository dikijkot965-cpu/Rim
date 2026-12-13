import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const migrationUrl = new URL('../supabase/migrations/20261213075856_rim_e2e_plaintext_media_guard.sql', import.meta.url);
const fixtureUrl = new URL('./sql/security-e2e-plaintext-media-guard.integration.sql', import.meta.url);
const workflowUrl = new URL('../.github/workflows/security-sql-integration.yml', import.meta.url);
const bootstrapUrl = new URL('../assets/js/rim-runtime-bootstrap.js', import.meta.url);

test('staged E2E media guard blocks every plaintext media route server-side', async () => {
  const [migration, fixture, workflow, bootstrap] = await Promise.all([
    readFile(migrationUrl, 'utf8'),
    readFile(fixtureUrl, 'utf8'),
    readFile(workflowUrl, 'utf8'),
    readFile(bootstrapUrl, 'utf8')
  ]);

  assert.match(migration, /rim_chat_plaintext_media_scope_allowed/);
  assert.match(migration, /e2e_plaintext_media_preflight_failed/);
  assert.match(migration, /v_pending_messages/);
  assert.match(migration, /v_pending_message_reactions/);
  assert.match(migration, /v_required_message_reactions/);
  assert.match(migration, /e2e_pending_history_quarantined/);
  assert.doesNotMatch(migration, /if v_pending_messages > 0/);
  assert.doesNotMatch(migration, /or v_pending_message_reactions > 0/);
  assert.match(workflow, /security-e2e-media-preflight-rejects-legacy\.sql/);
  assert.match(workflow, /security-e2e-group-privacy-invariant\.integration\.sql/);
  assert.match(migration, /rim_chat_media_upload_allowed\(p_name text\)[\s\S]*?volatile/i);
  assert.match(migration, /for share/i);
  assert.match(migration, /rim_guard_encrypted_message_write/);
  assert.match(migration, /rim_guard_e2e_plaintext_attachment/);
  assert.match(migration, /rim_guard_e2e_plaintext_voice/);
  assert.match(migration, /rim_guard_e2e_plaintext_message_reaction/);
  assert.match(migration, /rim_guard_e2e_conversation_plaintext_activation/);
  assert.match(fixture, /conversation with plaintext reaction activated E2E/);
  assert.match(fixture, /conversation with plaintext poll activated E2E/);
  assert.match(migration, /rim_guard_e2e_plaintext_chat_poll/);
  assert.match(migration, /v_required_message_reactions/);
  assert.match(migration, /v_e2e_chat_polls/);
  assert.match(fixture, /E2E message accepted plaintext reaction/);
  assert.match(fixture, /E2E conversation accepted plaintext poll/);
  assert.match(fixture, /E2E poll accepted plaintext option/);
  assert.match(fixture, /E2E poll accepted plaintext vote/);
  assert.match(migration, /image_path is not null/);
  assert.match(migration, /sticker_id is not null/);
  assert.match(migration, /e2e_required_plaintext_media_or_metadata_rejected/);
  assert.match(migration, /e2e_plaintext_attachment_rejected/);
  assert.match(migration, /e2e_plaintext_voice_rejected/);
  assert.match(migration, /new\.image_path is not null/);
  assert.match(migration, /rim_guard_e2e_channel_plaintext_write/);
  assert.match(migration, /rim_guard_e2e_channel_plaintext_wallpapers/);
  assert.match(migration, /e2e_channel_has_plaintext_wallpaper/);
  assert.equal(migration.split('create or replace function private.rim_guard_e2e_channel_plaintext_activation').length - 1, 1);
  assert.match(fixture, /channel with an existing plaintext wallpaper activated E2E/);
  assert.match(migration, /if coalesce\(parts\[2\], ''\) = 'channels' then/);
  assert.match(fixture, /E2E channel accepted a plaintext wallpaper/);
  const updatePolicy = migration.split('drop policy if exists chat_files_update_own_folder')[1] ?? '';
  assert.match(updatePolicy, /using[\s\S]*rim_chat_media_upload_allowed\(name\)/i);
  assert.match(updatePolicy, /with check[\s\S]*rim_chat_media_upload_allowed\(name\)/i);
  assert.match(migration, /for share/i);
  assert.match(migration, /if p_name is null or btrim\(p_name\) = '' then/i);
  assert.match(migration, /e2e_scope_pending_message_rejected/);
  assert.match(migration, /e2e_scope_mode_unknown/);
  assert.match(fixture, /legacy pending message was not retained unchanged/);
  assert.match(fixture, /legacy pending reaction was not retained unchanged/);
  assert.match(fixture, /pending scope accepted a new plaintext message after guard install/);
  assert.match(fixture, /pending scope accepted a new plaintext reaction after guard install/);
  assert.match(fixture, /pending scope with legacy history was promoted to required E2E/);
  assert.match(fixture, /pending E2E channel accepted a plaintext post/);
  assert.match(fixture, /E2E channel accepted a plaintext poll/);
  assert.match(fixture, /E2E channel accepted a plaintext poll vote/);
  assert.match(fixture, /E2E channel accepted a plaintext reaction/);
  assert.match(fixture, /E2E channel accepted a plaintext comment/);
  assert.match(fixture, /E2E channel accepted a plaintext scheduled post/);
  assert.match(fixture, /E2E channel accepted a plaintext wallpaper/);
  assert.match(migration, /for share;/i);
  assert.match(fixture, /E2E channel post accepted a pre-existing plaintext media path/);
  assert.match(fixture, /NULL Storage object name must fail closed/);
  assert.match(fixture, /E2E channel wallpaper path bypassed Storage guard/);
  assert.match(fixture, /empty Storage path segment must fail closed/);


  assert.match(fixture, /E2E audio upload bypassed storage guard/);
  assert.match(fixture, /attachment metadata was allowed in E2E scope/);
  assert.match(fixture, /voice metadata was allowed in E2E scope/);
  assert.match(fixture, /folder without a filename must fail closed/);
  assert.match(fixture, /UPDATE policy allowed overwriting an existing E2E media object/);
  assert.match(fixture, /UPDATE WITH CHECK did not reject a move into an E2E folder/);
  assert.match(workflow, /rim_e2e_media_guard_test/);
  assert.match(workflow, /Verify E2E media preflight still rejects invalid required-scope plaintext/);
  assert.match(workflow, /invalid_required_messages=1/);
  assert.match(workflow, /security-e2e-plaintext-media-guard\.integration\.sql/);
});


test('E2E encrypted media client path is enabled only alongside the installed Storage guard', async () => {
  const bootstrap = await readFile(new URL('../assets/js/rim-runtime-bootstrap.js', import.meta.url), 'utf8');
  assert.match(bootstrap, /e2eEncryptedMediaStorageEnabled:\s*true/);
  assert.match(bootstrap, /e2eDeviceLinkPrimaryProofEnabled:\s*true/);
});
