import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const migration = fs.readFileSync(new URL('../supabase/archive/unapplied/20261218152000_rim_zladen_e2e_scope_hardening.sql', import.meta.url), 'utf8');
const helpGuard = fs.readFileSync(new URL('../supabase/migrations/20261128054228_rim_iteration_183_zladen_help_secret_scope_guard.sql', import.meta.url), 'utf8');
const controller = fs.readFileSync(new URL('../src/application/zladen-group-console-controller.js', import.meta.url), 'utf8');

const dispatchers = [
  'rim_zladen_before_message_controls',
  'rim_zladen_filter_commands',
  'rim_zladen_filter_content',
  'rim_zladen_group_bot_arrival',
  'rim_zladen_group_welcome',
  'rim_zladen_handle_clan_commands',
  'rim_zladen_handle_command_controls',
  'rim_zladen_handle_extended_message',
  'rim_zladen_handle_games_economy_triggers',
  'rim_zladen_handle_member_join_triggers',
  'rim_zladen_handle_menu_message',
  'rim_zladen_handle_message',
  'rim_zladen_handle_social_games',
  'rim_zladen_track_member_message'
];

test('every Zlydia content and membership dispatcher uses the shared privacy guard', () => {
  for (const name of dispatchers) {
    const start = migration.indexOf(`CREATE OR REPLACE FUNCTION private.${name}(`);
    assert.notEqual(start, -1, `missing replacement for ${name}`);
    const next = migration.indexOf('CREATE OR REPLACE FUNCTION private.', start + 1);
    const block = migration.slice(start, next === -1 ? migration.length : next);
    assert.match(block, /private\.rim_zladen_scope_is_excluded\(/, `${name} must use the shared E2E/secret guard`);
  }
});

test('all replacement PL/pgSQL functions have complete body and statement terminators', () => {
  assert.doesNotMatch(migration, /^end \$function\$$/m);
  assert.doesNotMatch(migration, /^\$function\$$/m);
  assert.match(migration, /end; \$function\$;/);
});

test('the shared guard excludes pending E2E, required E2E and secret conversations', () => {
  assert.match(migration, /coalesce\(p_e2e_mode, 'off'\) IN \('pending', 'required'\)/);
  assert.match(migration, /OR coalesce\(p_is_secret, false\)/);
  assert.match(migration, /REVOKE ALL ON FUNCTION private\.rim_zladen_scope_is_excluded\(text, boolean\) FROM public, anon, authenticated/);
});

test('the existing detailed-help dispatcher retains its secret and pending-scope guard', () => {
  assert.match(helpGuard, /v_is_secret is true/);
  assert.match(helpGuard, /coalesce\(v_e2e_mode, 'off'\) in \('pending', 'required'\)/);
});

test('the RIM group console refuses commands in pending, required and secret scopes', () => {
  assert.match(controller, /\['required', 'pending'\]\.includes\(group\.data\.e2e_mode\)/);
  assert.match(controller, /group\.data\.is_secret === true/);
});


test('Zlydia analytics refuses secret and E2E scopes before reading group statistics', () => {
  const start = migration.indexOf('CREATE OR REPLACE FUNCTION public.rim_zladen_get_group_analytics(');
  assert.notEqual(start, -1);
  const block = migration.slice(start);
  assert.match(block, /select type,created_by,e2e_mode,is_secret/);
  assert.match(block, /private\.rim_zladen_scope_is_excluded\(v_e2e, v_is_secret\)/);
});
