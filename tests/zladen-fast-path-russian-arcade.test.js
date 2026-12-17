import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const moderation = fs.readFileSync(new URL('../supabase/archive/unapplied/20261218003000_rim_zladen_fast_dispatch_russian_commands_replies.sql', import.meta.url), 'utf8');
const performance = fs.readFileSync(new URL('../supabase/archive/unapplied/20261218004000_rim_zladen_game_dispatch_fast_path.sql', import.meta.url), 'utf8');
const arcade = fs.readFileSync(new URL('../supabase/archive/unapplied/20261218005000_rim_zladen_arcade_games.sql', import.meta.url), 'utf8');

test('ordinary chat bypasses the expensive command dispatchers', () => {
  assert.match(moderation, /ordinary conversation must not pay the cost of the command dispatcher/);
  assert.match(moderation, /ordinary chat messages/);
  assert.match(performance, /ordinary chat exits before any table lookup/);
  assert.match(performance, /skip ordinary messages immediately/);
});

test('Russian moderation phrases resolve usernames and keep the existing permission checks', () => {
  for (const phrase of ["when 'бан'", "when 'разбан'", "when 'мут'", "when 'размут'", "when 'кик'", "when 'варн'"]) {
    assert.ok(moderation.includes(phrase), 'missing Russian alias ' + phrase);
  }
  assert.match(moderation, /lower\(p\.username\)=lower\(regexp_replace\(split_part\(v_rest,' ',1\),'\^@',''\)\)/);
  assert.match(moderation, /Команды модерации доступны только администраторам/);
  assert.match(moderation, /Нельзя применить это действие к себе, владельцу или администратору/);
});

test('bot command, economy and social replies are attached to the invoking message', () => {
  assert.match(moderation, /client_message_id,reply_to_message_id/);
  assert.match(performance, /zladen-game-economy:'\|\|new\.id::text,new\.id/);
  assert.match(performance, /zladen-social:' \|\| new\.id::text,\s*new\.id/);
  assert.match(arcade, /client_message_id,reply_to_message_id/);
});

test('arcade games persist scores and enforce the daily Mini-RKN cooldown', () => {
  for (const table of ['rim_zladen_arcade_state','rim_zladen_arcade_scores','rim_zladen_arcade_duels','rim_zladen_arcade_cooldowns','rim_zladen_rail_events']) {
    assert.match(arcade, new RegExp('create table if not exists public\\.' + table));
  }
  for (const phrase of ['найди груз','квест начать','мини-ркн','принять дуэль','бочка %','решение %']) assert.ok(arcade.includes(phrase));
  assert.match(arcade, /now\(\)\+interval '24 hours'/);
  assert.match(arcade, /jsonb_array_length\(options\)=6/);
  assert.match(arcade, /alternative civilian infrastructure management event catalogue/i);
  assert.doesNotMatch(arcade, /марихуан|каннабис|наркотик/i);
});

test('rail quest includes a shuffled ten-event run and six choices per event', () => {
  assert.match(arcade, /where is_active/);
  assert.match(arcade, /ordinality<=10/);
  assert.match(arcade, /for v_pick in 0\.\.5 loop/);
  assert.match(arcade, /v_progress>=100 and v_budget>=0 and v_morale>=20/);
});
