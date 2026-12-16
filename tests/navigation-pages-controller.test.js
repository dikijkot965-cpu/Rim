import test from 'node:test';
import assert from 'node:assert/strict';
import { NavigationPagesController } from '../src/application/navigation-pages-controller.js';

test('Tools renders the finance workspace and invokes its registered opener', () => {
  let openCount = 0;
  let clickHandler = null;
  const tile = {
    getAttribute(name) { return name === 'data-rim-nav' ? 'rimOpenFinance' : null; },
    addEventListener(name, handler) { if (name === 'click') clickHandler = handler; }
  };
  const body = {
    innerHTML: '',
    querySelectorAll(selector) { return selector === 'button[data-rim-nav]' ? [tile] : []; }
  };
  const section = {
    classList: { toggle() {} },
    style: {},
    querySelector(selector) { return selector === '.rim-section-body' ? body : null; }
  };
  const elements = new Map([
    ['toolsSection', section],
    ['tabToolsFull', { classList: { add() {}, remove() {} } }]
  ]);
  const documentRef = {
    getElementById(id) { return elements.get(id) || null; },
    querySelector() { return null; }
  };
  const windowRef = {
    rimOpenFinance() { openCount += 1; },
    isImperator() { return false; }
  };
  const controller = new NavigationPagesController({ documentRef, windowRef });

  controller.openTools();

  assert.match(body.innerHTML, /data-rim-nav="rimOpenFinance"/);
  assert.match(body.innerHTML, /Финансы/);
  assert.equal(typeof clickHandler, 'function');
  clickHandler();

  assert.equal(openCount, 1);
});


test('Tools exposes exactly three financial workspaces and restores the RIN entry', () => {
  const handlers = new Map();
  const tiles = [];
  const body = {
    innerHTML: '',
    querySelectorAll(selector) { return selector === 'button[data-rim-nav]' ? tiles : []; }
  };
  const section = {
    classList: { toggle() {} },
    style: {},
    querySelector(selector) { return selector === '.rim-section-body' ? body : null; }
  };
  const elements = new Map([
    ['toolsSection', section],
    ['tabToolsFull', { classList: { add() {}, remove() {} } }]
  ]);
  const documentRef = {
    getElementById(id) { return elements.get(id) || null; },
    querySelector() { return null; }
  };
  const windowRef = {
    rimOpenFinance() {},
    rimOpenExchanges() {},
    rimOpenBanks() {},
    rimOpenRinChat() {},
    openMorePage() {},
    isImperator() { return false; }
  };
  const controller = new NavigationPagesController({ documentRef, windowRef });
  controller.openTools();

  assert.match(body.innerHTML, /data-rim-nav="rimOpenFinance"/);
  assert.match(body.innerHTML, /data-rim-nav="rimOpenExchanges"/);
  assert.match(body.innerHTML, /data-rim-nav="rimOpenBanks"/);
  assert.match(body.innerHTML, /data-rim-nav="rimOpenRinChat"/);
  assert.match(body.innerHTML, /Русская Императорская Нейросеть/);
  assert.match(body.innerHTML, /data-rim-nav="rimOpenFinance"/);
  assert.match(body.innerHTML, /data-rim-nav="rimOpenExchanges"/);
  assert.match(body.innerHTML, /data-rim-nav="rimOpenBanks"/);
  assert.doesNotMatch(body.innerHTML, /rimOpenCurrencies|Ассигнационный рынок|Римский Центральный Банк|Ключевая ставка|Экономика каналов|Пермская биржа|Финансовая аналитика|Императорская финансовая панель/);
  const financialTiles = body.innerHTML.match(/data-rim-nav="rimOpen(?:Finance|Exchanges|Banks)"/g) || [];
  assert.equal(financialTiles.length, 3);
  assert.doesNotMatch(body.innerHTML, /data-rim-nav="undefined"/);
});
