import test from 'node:test';
import assert from 'node:assert/strict';
import { ImperialCabinetController } from '../src/application/imperial-cabinet-controller.js';

test('open renders a finite non-negative integer notification badge', () => {
  let html = '';
  const controller = new ImperialCabinetController({
    showModal: value => { html = value; },
    notificationCount: () => 4.8,
    windowRef: null
  });
  controller.open();
  assert.match(html, /feature-count">4</);
  assert.match(html, /openBulletinBoard\(\)/);
});

test('open omits malformed and negative notification counts', () => {
  for (const value of [Number.NaN, Number.POSITIVE_INFINITY, -4, 0]) {
    let html = '';
    new ImperialCabinetController({
      showModal: value => { html = value; },
      notificationCount: () => value,
      windowRef: null
    }).open();
    assert.doesNotMatch(html, /feature-count/);
  }
});

test('open is safe without a browser window or modal adapter', () => {
  assert.doesNotThrow(() => new ImperialCabinetController({ windowRef: null }).open());
});

test('open remains available when the notification counter throws', () => {
  let html = '';
  new ImperialCabinetController({
    showModal: value => { html = value; },
    notificationCount: () => { throw new Error('notifications unavailable'); },
    windowRef: null
  }).open();
  assert.match(html, /Имперский кабинет/);
  assert.doesNotMatch(html, /feature-count/);
});
