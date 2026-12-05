import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const migration = await readFile(new URL('../supabase/migrations/20261205094512_rim_e2e_group_member_insert_guard.sql', import.meta.url), 'utf8');

test('E2E group member inserts lock the parent row and reject new members after activation', () => {
  assert.match(migration, /before insert on public\.conversation_members/i);
  assert.match(migration, /from public\.conversations c where c\.id = new\.conversation_id for update/i);
  assert.match(migration, /coalesce\(v_mode, 'off'\) in \('pending', 'required'\)/i);
  assert.match(migration, /e2e_group_member_add_requires_device_verification/i);
});

test('secret group creation inserts its initial member set while off, then atomically marks E2E required', () => {
  const create = migration.slice(migration.indexOf('create or replace function public.rim_create_group_chat_v2'));
  const offInsert = create.indexOf("'off',0,null");
  const ownerInsert = create.indexOf("insert into public.conversation_members");
  const invitedLoop = create.indexOf("for v_invited in");
  const capability = create.indexOf("insert into private.rim_e2e_activation_context");
  const activate = create.indexOf("set e2e_mode='required'");
  assert.ok(offInsert >= 0 && ownerInsert > offInsert && invitedLoop > ownerInsert);
  assert.ok(capability > invitedLoop && activate > capability);
  assert.match(create, /delete from private\.rim_e2e_activation_context/i);
});

test('group creation elevation is authenticated-only and uses an empty search_path', () => {
  const create = migration.slice(migration.indexOf('create or replace function public.rim_create_group_chat_v2'));
  assert.match(create, /security definer set search_path to ''/i);
  assert.match(create, /auth\.uid\(\)/i);
  assert.match(create, /revoke all on function public\.rim_create_group_chat_v2\(text,\s*uuid\[\],\s*boolean,\s*text,\s*boolean\) from public, anon/i);
  assert.match(create, /grant execute on function public\.rim_create_group_chat_v2\(text,\s*uuid\[\],\s*boolean,\s*text,\s*boolean\) to authenticated/i);
});
