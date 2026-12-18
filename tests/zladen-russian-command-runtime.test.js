import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const runtime = readFileSync(new URL('../supabase/migrations/20261218083541_rim_zladen_russian_command_runtime.sql', import.meta.url), 'utf8');
const plural = readFileSync(new URL('../supabase/migrations/20261218085000_rim_zladen_plural_trigger_alias.sql', import.meta.url), 'utf8');

test('Russian command runtime normalizes aliases without rewriting the user message', () => {
  assert.match(runtime, /create or replace function private\.rim_zladen_command_token/);
  assert.match(runtime, /when 'меню' then '\/menu'/);
  assert.match(runtime, /when 'бан' then '\/ban'/);
  assert.match(runtime, /when 'мут' then '\/mute'/);
  assert.match(runtime, /private\.rim_zladen_command_rest\(new\.body\)/);
  assert.match(runtime, /v_definition:=replace\(v_definition/);
});

test('ordinary messages exit before command-handler lookups', () => {
  assert.match(runtime, /if not private\.rim_zladen_is_command\(new\.body\) then return new; end if;/);
  assert.match(runtime, /rim_zladen_before_message_controls/);
});

test('all Zlydia replies are threaded through one BEFORE INSERT hook', () => {
  assert.match(runtime, /create or replace function private\.rim_zladen_attach_reply_parent/);
  assert.match(runtime, /new\.reply_to_message_id:=v_source_id/);
  assert.match(runtime, /before insert on public\.chat_messages/);
  assert.match(runtime, /zladen-\(command\|ext\|game-economy\|social\|filter\|clan/);
});

test('Russian subcommands include filters, clans, triggers and antispam', () => {
  assert.match(runtime, /v_command='\/filter'/);
  assert.match(runtime, /v_command='\/clan'/);
  assert.match(runtime, /v_command='\/trigger'/);
  assert.match(runtime, /v_command='\/antispam'/);
  assert.match(plural, /триггеры/);
});
