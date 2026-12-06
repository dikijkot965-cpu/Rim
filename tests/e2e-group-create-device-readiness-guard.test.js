import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const migration = await readFile(new URL('../supabase/migrations/20261206085142_rim_e2e_group_creation_device_readiness_guard.sql', import.meta.url), 'utf8');

test('secret group creation requires a compatible active device for every initial member', () => {
  assert.match(migration, /d\.status = 'active'/i);
  assert.match(migration, /d\.enabled is true/i);
  assert.match(migration, /d\.registered is true/i);
  assert.match(migration, /d\.protocol_profile = 'OPEN-E2EE-SP1'/i);
  assert.match(migration, /not exists \([\s\S]*?from public\.rim_e2e_relay_devices d[\s\S]*?d\.user_id = cm\.user_id/i);
  assert.match(migration, /Все участники секретной группы должны заранее зарегистрировать совместимое E2E-устройство/);
  assert.match(migration, /using errcode = '55000'/i);
});

test('compatible device rows are locked before activation to prevent concurrent revocation', () => {
  const lock = migration.indexOf('for share of d');
  const readinessCheck = migration.indexOf('from public.conversation_members cm' + String.fromCharCode(10) + '      where cm.conversation_id = v_conversation_id');
  const activation = migration.indexOf('insert into private.rim_e2e_activation_context');
  assert.ok(lock >= 0 && readinessCheck > lock && activation > readinessCheck);
});

test('ordinary groups bypass the E2E readiness gate and RPC security attributes remain intact', () => {
  assert.match(migration, /if coalesce\(p_e2e_enabled, false\) then[\s\S]*?Все участники секретной группы/);
  assert.match(migration, /security definer/i);
  assert.match(migration, /set search_path to ''/i);
  assert.match(migration, /auth\.uid\(\)/i);
  assert.match(migration, /set e2e_mode = 'required'/i);
});
