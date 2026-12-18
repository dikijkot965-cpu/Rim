import test from 'node:test';
import assert from 'node:assert/strict';
import { SettingsShellController } from '../src/application/settings-shell-controller.js';

test('open paints theme language privacy and blocks controls', () => {
  const pages = [];
  const controller = new SettingsShellController({
    getTheme: () => 'dark',
    getLanguage: () => 'en',
    getPrivacy: () => ({ showOnline: false, allowForward: true, showRead: false }),
    showModal: html => pages.push(html),
    documentRef: { querySelector() { return null; }, getElementById() { return null; } },
    windowRef: {}
  });
  controller.open();
  assert.match(pages[0], /modal-title">Настройки/);
  assert.match(pages[0], /value="dark" selected/);
  assert.match(pages[0], /value="en" selected/);
  assert.match(pages[0], /id="rimOnline"/);
  assert.match(pages[0], /data-rim-settings-action="blocks"/);
  assert.match(pages[0], /data-rim-settings-action="save-privacy"/);
  assert.match(pages[0], /data-rim-settings-action="e2e-devices"/);
  assert.match(pages[0], /data-rim-settings-action="telegram-bot"/);
});

test('settings shell groups appearance, privacy, security and integrations without removing actions', async () => {
  const { readFile } = await import('node:fs/promises');
  const source = await readFile(new URL('../src/application/settings-shell-controller.js', import.meta.url), 'utf8');
  for (const section of ['rim-settings-shell','rim-settings-card','Внешний вид','Конфиденциальность','Безопасность аккаунта','Подключения и интеграции']) {
    assert.ok(source.includes(section), 'missing settings section: ' + section);
  }
  for (const action of ['profile','save-privacy','recovery-phrase','recovery-codes','seed-only','device-lock','e2e-devices','telegram-bot','mcp','notifications','blocks','done']) {
    assert.ok(source.includes('data-rim-settings-action="' + action + '"'), 'missing action: ' + action);
  }
});

test('settings expose the seasonal New Year theme option', () => {
  const pages=[];
  const controller=new SettingsShellController({getTheme:()=> 'new-year',showModal:html=>pages.push(html),documentRef:{querySelector(){return null;},getElementById(){return null;}},windowRef:{}});
  controller.open();
  assert.match(pages[0],/value="new-year" selected/);
  assert.match(pages[0],/Новогодняя/);
});
