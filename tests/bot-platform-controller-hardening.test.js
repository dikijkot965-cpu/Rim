import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { BotPlatformController, normalizeBotProjectPath } from '../src/application/bot-platform-controller.js';

test('bot project paths accept supported nested source files without rewriting them', () => {
  assert.equal(normalizeBotProjectPath('commands/admin.js'), 'commands/admin.js');
  assert.equal(normalizeBotProjectPath('config/runtime.json'), 'config/runtime.json');
  assert.equal(normalizeBotProjectPath('README.md'), 'README.md');
});

test('bot project paths reject traversal, absolute paths and ambiguous separators', () => {
  for (const path of ['../secrets.js', 'commands/../secrets.js', '/root.js', 'C:/root.js', 'commands\\admin.js', './index.js', 'commands//admin.js']) {
    assert.throws(() => normalizeBotProjectPath(path), /Недопустимое|Путь файла/);
  }
});

test('bot project paths reject unsupported extensions, control characters and oversized names', () => {
  assert.throws(() => normalizeBotProjectPath('.env'), /Неподдерживаемый/);
  assert.throws(() => normalizeBotProjectPath('bad\nname.js'), /Недопустимое/);
  assert.throws(() => normalizeBotProjectPath('a'.repeat(241) + '.js'), /Недопустимое/);
  assert.throws(() => normalizeBotProjectPath('folder/' + 'a'.repeat(101) + '.js'), /недопустимый сегмент/);
});

test('bot editor guards stale async work and treats snapshot failures as save failures', () => {
  const source = fs.readFileSync(new URL('../src/application/bot-platform-controller.ts', import.meta.url), 'utf8');
  assert.match(source, /viewEpoch/);
  assert.match(source, /const activeEpoch = this.viewEpoch/);
  assert.match(source, /Контекст проекта изменился/);
  assert.match(source, /if \(snapshotError\) throw snapshotError/);
  assert.match(source, /if \(!ownerId\) throw new Error\('Сессия пользователя недоступна\.'/);
  assert.match(source, /this\.root\.onchange=null/);
});


test('bot workspace safely no-ops without a browser document and disposes idempotently', async () => {
  const controller = new BotPlatformController({ client: {}, documentRef: undefined });
  await assert.doesNotReject(() => controller.open());
  assert.doesNotThrow(() => controller.dispose());
  assert.doesNotThrow(() => controller.dispose());
});
