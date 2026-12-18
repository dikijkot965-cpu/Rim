import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const moderation = fs.readFileSync(new URL('../supabase/archive/unapplied/20261218003000_rim_zladen_fast_dispatch_russian_commands_replies.sql', import.meta.url), 'utf8');
const performance = fs.readFileSync(new URL('../supabase/archive/unapplied/20261218004000_rim_zladen_game_dispatch_fast_path.sql', import.meta.url), 'utf8');
const runtime = fs.readFileSync(new URL('../supabase/migrations/20261218083541_rim_zladen_russian_command_runtime.sql', import.meta.url), 'utf8');
const plural = fs.readFileSync(new URL('../supabase/migrations/20261218084224_rim_zladen_plural_trigger_alias.sql', import.meta.url), 'utf8');

test('ordinary chat bypasses command dispatch before expensive reads', () => {
  assert.match(moderation, /ordinary conversation must not pay the cost of the command dispatcher/);
  assert.match(performance, /ordinary chat exits before any table lookup/);
  assert.match(performance, /skip ordinary messages immediately/);
  assert.match(runtime, /if not private\.rim_zladen_is_command\(new\.body\) then return new; end if;/);
});

test('Russian moderation aliases preserve server-side authorization checks', () => {
  for (const phrase of ["when 'бан'", "when 'разбан'", "when 'мут'", "when 'размут'", "when 'кик'", "when 'варн'"]) {
    assert.ok(moderation.includes(phrase), 'missing Russian alias ' + phrase);
  }
  assert.match(moderation, /Команды модерации доступны только администраторам/);
  assert.match(moderation, /Нельзя применить это действие к себе, владельцу или администратору/);
  assert.match(runtime, /when 'бан' then '\/ban'/);
  assert.match(runtime, /when 'мут' then '\/mute'/);
});

test('all Zlydia reply routes receive the source message as their reply parent', () => {
  assert.match(moderation, /client_message_id,reply_to_message_id/);
  assert.match(performance, /zladen-game-economy:'\|\|new\.id::text,new\.id/);
  assert.match(performance, /zladen-social:'\|\|new\.id::text,new\.id/);
  assert.match(runtime, /create trigger rim_zladen_attach_reply_parent before insert on public\.chat_messages/);
  assert.match(runtime, /new\.reply_to_message_id:=v_source_id/);
  assert.ok(runtime.includes("coalesce(new.client_message_id,'') !~ '^zladen-"));
});

test('plural Russian trigger command maps to the existing trigger handler', () => {
  assert.match(plural, /триггеры/);
  assert.match(plural, /\/trigger/);
});

test('unreviewed game-content migrations remain archived and are not production migrations', () => {
  for (const name of [
    '20261218005000_rim_zladen_arcade_games.sql',
    '20261218006000_rim_zladen_rail_quest_narrative_expansion.sql'
  ]) {
    assert.equal(fs.existsSync(new URL('../supabase/archive/unapplied/' + name, import.meta.url)), true);
    assert.equal(fs.existsSync(new URL('../supabase/migrations/' + name, import.meta.url)), false);
  }
});
