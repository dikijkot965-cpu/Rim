import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { buildZladenClanGroupCommand, isZladenCommandText } from '../src/application/zladen-group-console-controller.js';

const migration = fs.readFileSync(new URL('../supabase/archive/unapplied/20261218_zladen_group_networks.sql', import.meta.url), 'utf8');
const controller = fs.readFileSync(new URL('../src/application/zladen-group-console-controller.js', import.meta.url), 'utf8');

test('group network forms generate only validated Russian commands', () => {
  assert.equal(buildZladenClanGroupCommand({ action: 'link', slug: 'publicnet' }), 'клан группа связать publicnet');
  assert.equal(buildZladenClanGroupCommand({ action: 'unlink', slug: 'publicnet' }), 'клан группа отвязать publicnet');
  assert.equal(buildZladenClanGroupCommand({ action: 'list', slug: 'publicnet' }), 'клан группы publicnet');
  assert.equal(buildZladenClanGroupCommand({ action: 'catalog' }), 'клан каталог');
  assert.equal(isZladenCommandText('клан каталог'), true);
  assert.throws(() => buildZladenClanGroupCommand({ action: 'link', slug: 'bad slug' }), /Slug/);
  assert.throws(() => buildZladenClanGroupCommand({ action: 'unknown', slug: 'publicnet' }), /Неизвестное действие/);
});

test('group console exposes opt-in community links and blocks secret conversations', () => {
  assert.match(controller, /Сеть сообществ/);
  assert.match(controller, /data-zcf="clan-link"/);
  assert.match(controller, /data-zcf="clan-unlink"/);
  assert.match(controller, /data-zcf="clan-groups"/);
  assert.match(controller, /is_secret === true/);
  assert.match(migration, /rim_zladen_clan_groups/);
  assert.match(migration, /clan_role in \('leader', 'deputy'\)/);
  assert.match(migration, /cm\.role in \('owner', 'admin'\)/);
  assert.match(migration, /coalesce\(g\.is_secret, false\) is false/);
  assert.doesNotMatch(migration, /insert into public\.conversation_members/i);
});
