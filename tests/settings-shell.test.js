import test from 'node:test';
import assert from 'node:assert/strict';
import { SettingsShellController } from '../src/application/settings-shell-controller.js';

test('open paints theme language privacy and blocks controls', () => {
  const pages = [];
  const controller = new SettingsShellController({
    getTheme: () => 'dark',
    getLanguage: () => 'en',
    getPrivacy: () => ({ showOnline: false, allowForward: true, showRead: false, blurLastMessagePreviews: true }),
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
  const source = await readFile(new URL('../src/application/settings-shell-controller.ts', import.meta.url), 'utf8');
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
  assert.match(pages[0],/Новый год/);
});


test('settings bind only to the modal instance created by the latest open call', async () => {
  const makeNode = () => ({
    listeners: {},
    addEventListener(name, callback) { this.listeners[name] = callback; },
    getAttribute(name) { return name === 'data-rim-settings-action' ? 'done' : null; }
  });
  const makeModal = () => {
    const theme = makeNode();
    const language = makeNode();
    const action = makeNode();
    const shell = {};
    return {
      isConnected: true,
      theme, language, action,
      querySelector(selector) {
        if (selector === '.rim-settings-shell') return shell;
        if (selector === '#themeSelect') return theme;
        if (selector === '#languageSelect') return language;
        return null;
      },
      querySelectorAll(selector) {
        return selector === '[data-rim-settings-action]' ? [action] : [];
      }
    };
  };
  const first = makeModal();
  const second = makeModal();
  let queryCount = 0;
  const controller = new SettingsShellController({
    showModal: () => {},
    documentRef: { querySelector: () => (++queryCount === 1 ? first : second) },
    windowRef: { changeTheme() {}, changeLanguage() {}, closeModal() {} }
  });

  controller.open();
  controller.open();
  await new Promise(resolve => queueMicrotask(resolve));

  assert.equal(first.theme.listeners.change, undefined, 'stale modal must not receive handlers');
  assert.equal(second.theme.listeners.change instanceof Function, true, 'latest settings modal receives theme handler');
  assert.equal(second.language.listeners.change instanceof Function, true, 'latest settings modal receives language handler');
  assert.equal(second.action.listeners.click instanceof Function, true, 'latest settings modal receives action handler');
});


test('settings shell safely renders without a browser document', () => {
  const pages = [];
  const controller = new SettingsShellController({
    documentRef: undefined,
    windowRef: {},
    showModal: html => pages.push(html)
  });
  assert.doesNotThrow(() => controller.open());
  assert.equal(pages.length, 1);
});
