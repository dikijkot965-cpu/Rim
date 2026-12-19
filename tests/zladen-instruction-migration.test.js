import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const migration = await readFile(new URL('../supabase/migrations/20261220120000_rim_zladen_instruction_and_reply_order.sql', import.meta.url), 'utf8');

test('Zlydya replies are threaded and timestamped after their source message', () => {
  assert.match(migration, /new\.reply_to_message_id\s*:=\s*v_source_id/);
  assert.match(migration, /v_source_created_at\s*\+\s*interval '1 millisecond'/);
  assert.match(migration, /greatest\(clock_timestamp\(\),new\.created_at\+interval '1 millisecond'\)/);
});

test('Злыдя инструкция returns a Russian feature guide only in non-E2E conversations', () => {
  assert.match(migration, /злыдя инструкция/);
  assert.match(migration, /'/);
  for (const phrase of ['МОДЕРАЦИЯ','ПРАВИЛА И ЗАЩИТА ГРУППЫ','КОМАНДЫ И ПРАВА','ОПРОСЫ И НАПОМИНАНИЯ','ВНУТРЕННЯЯ ЭКОНОМИКА','КЛАНЫ']) assert.ok(migration.includes(phrase), phrase);
  assert.match(migration, /coalesce\(v_e2e_mode,'off'\) in \('pending','required'\)/);
  assert.match(migration, /coalesce\(v_is_secret,false\)/);
  assert.match(migration, /after insert on public\.chat_messages/i);
  assert.match(migration, /reply_to_message_id,created_at/);
  assert.match(migration, /new\.created_at:=greatest\(coalesce\(new\.created_at,clock_timestamp\(\)\),v_source_created_at\+interval '1 millisecond'\)/);
});
