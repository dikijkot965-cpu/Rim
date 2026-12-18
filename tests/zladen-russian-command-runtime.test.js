import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { isZladenCommandText } from '../src/application/zladen-group-console-controller.js';

const runtime = readFileSync(new URL('../supabase/migrations/20261218083541_rim_zladen_russian_command_runtime.sql', import.meta.url), 'utf8');
const pluralFirst = readFileSync(new URL('../supabase/migrations/20261218084124_rim_zladen_plural_trigger_alias.sql', import.meta.url), 'utf8');
const plural = readFileSync(new URL('../supabase/migrations/20261218084224_rim_zladen_plural_trigger_alias.sql', import.meta.url), 'utf8');
const onboarding = readFileSync(new URL('../supabase/migrations/20261218084848_rim_zladen_russian_onboarding_copy.sql', import.meta.url), 'utf8');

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


test('plural trigger alias migrations are safe to replay', () => {
  assert.ok(pluralFirst.includes("if v_definition = v_original then"));
  assert.ok(pluralFirst.includes("if position('when ''триггеры'' then ''/trigger''' in v_definition)=0 then"));
  assert.ok(plural.includes("if v_definition = v_original and position('when ''триггеры'' then ''/trigger''' in v_definition)=0 then"));
  assert.ok(plural.includes("Could not add plural trigger alias to command normalizer"));
});

test('onboarding, help and menu copy are Russian-first while slash aliases remain compatible', () => {
  assert.match(onboarding, /when 'команды' then '\/menu'/);
  assert.match(onboarding, /Напиши «меню»/);
  assert.match(onboarding, /бан @username причина/);
  assert.match(onboarding, /Команды вводятся обычными русскими словами, без слеша/);
  assert.match(onboarding, /Фильтры Злыди: фильтр ссылки вкл/);
});

test('remaining purchase usage copy is Russian-first', () => {
  const purchase = readFileSync(new URL('../supabase/migrations/20261218085853_rim_zladen_localize_buy_usage.sql', import.meta.url), 'utf8');
  assert.match(purchase, /Формат: купить ключ \[количество\]/);
  assert.match(purchase, /Список предметов: магазин/);
});


test('every server-side Russian command alias is accepted by the RIM group console', () => {
  const sources = [runtime, pluralFirst, plural, onboarding];
  const aliases = new Set(sources.flatMap(source =>
    [...source.matchAll(/when '([^']+)' then '\\/[a-z_]+/g)].map(match => match[1])
  ));
  for (const alias of aliases) {
    assert.equal(isZladenCommandText(alias), true, 'UI must accept server alias: ' + alias);
  }
});
