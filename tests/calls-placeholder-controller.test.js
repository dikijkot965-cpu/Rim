import test from 'node:test';
import assert from 'node:assert/strict';
import { CallsPlaceholderController } from '../src/application/calls-placeholder-controller.js';

test('calls placeholder renders an explicit not-yet-connected state through the page port', () => {
  let page = null;
  const controller = new CallsPlaceholderController({
    openPage: (title, html) => { page = { title, html }; },
    windowRef: null
  });
  controller.open();
  assert.equal(page.title, 'Звонки и видеозвонки');
  assert.match(page.html, /Функция находится в разработке/);
  assert.match(page.html, /Кнопки пока не начинают реальный звонок/);
  assert.doesNotMatch(page.html, /onclick=/i);
});

test('calls placeholder safely no-ops without a window or page adapter', () => {
  const controller = new CallsPlaceholderController({ windowRef: null });
  assert.doesNotThrow(() => controller.open());
});
