import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const migration = await readFile(new URL('../supabase/migrations/20261218083541_rim_zladen_russian_command_runtime.sql', import.meta.url), 'utf8');

test('Russian-first command runtime maps moderation and core commands to canonical handlers', () => {
  for (const fragment of [
    "when 'меню' then '/menu'",
    "when 'помощь' then '/menu'",
    "when 'бан' then '/ban'",
    "when 'разбан' then '/unban'",
    "when 'мут' then '/mute'",
    "when 'размут' then '/unmute'",
    "when 'фильтр' then '/filter'",
    "when 'триггер' then '/trigger'"
  ]) assert.ok(migration.includes(fragment), fragment);
});

test('Russian subcommands are normalized to canonical filter, clan and trigger arguments', () => {
  assert.match(migration, /when 'ссылки' then 'links'/);
  assert.match(migration, /when 'добавить' then 'add'/);
  assert.match(migration, /when 'удалить' then 'del'/);
  assert.match(migration, /when 'вкл' then 'on'/);
  assert.match(migration, /when 'выкл' then 'off'/);
  assert.match(migration, /when 'создать' then 'create'/);
});

test('command handlers retain a fast path for ordinary non-command messages', () => {
  assert.match(migration, /if not private\.rim_zladen_is_command\(new\.body\) then return new; end if;/);
  assert.match(migration, /create or replace function private\.rim_zladen_is_command\(p_body text\)/);
});

test('Zlydya replies are linked to the source message by the before-insert trigger', () => {
  assert.match(migration, /create or replace function private\.rim_zladen_attach_reply_parent\(\)/);
  assert.match(migration, /new\.reply_to_message_id:=v_source_id/);
  assert.match(migration, /create trigger rim_zladen_attach_reply_parent before insert on public\.chat_messages/);
});
