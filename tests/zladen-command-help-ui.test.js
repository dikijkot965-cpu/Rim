import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync(new URL('../src/application/zladen-group-console-controller.js', import.meta.url), 'utf8');

test('Zladen quick-command panel uses Russian words and explains each action', () => {
  assert.match(source, /const QUICK_COMMANDS = \[/);
  assert.match(source, /COMMAND_DESCRIPTIONS/);
  assert.match(source, /\['Помощь', 'помощь'/);
  assert.match(source, /\['Меню', 'меню'/);
  assert.match(source, /Подключить Злыдю к группе/);
  assert.match(source, /rim-zc-onboarding/);
  assert.match(source, /reply_to_message_id|привязываются к исходной команде/);
});
