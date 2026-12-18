import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const app = readFileSync(new URL('../src/app.js', import.meta.url), 'utf8');
const groupCommands = readFileSync(new URL('../src/application/group-command-service.js', import.meta.url), 'utf8');

test('Zlydia group picker awaits the add operation and opens the management console on success', () => {
  assert.match(app, /const zladenGroupPickerHandler = async event =>/);
  assert.match(app, /await window\.rimGroupAddZladen\?\.\(groupId\)/);
  assert.match(app, /await window\.rimOpenZladenConsole\?\.\(groupId\)/);
  assert.match(app, /data-rim-add-zladen-group/);
});

test('group onboarding explains E2E and does not grant administrator rights automatically', () => {
  assert.match(app, /владелец или администратор/);
  assert.match(app, /права администратора автоматически/);
  assert.match(app, /E2E-защищённых группах бот не устанавливается/);
  assert.match(groupCommands, /rim_group_add_member/);
});
