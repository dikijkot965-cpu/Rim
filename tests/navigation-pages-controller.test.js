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


test('Tools exposes five financial workspaces and restores the RIN entry', () => {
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
    rimOpenCurrencies() {},
    rimOpenExchanges() {},
    rimOpenBanks() {},
    rimOpenRcb() {},
    rimOpenRinChat() {},
    openMorePage() {},
    isImperator() { return false; }
  };
  const controller = new NavigationPagesController({ documentRef, windowRef });
  controller.openTools();

  assert.match(body.innerHTML, /data-rim-nav="rimOpenFinance"/);
  assert.match(body.innerHTML, /data-rim-nav="rimOpenCurrencies"/);
  assert.match(body.innerHTML, /Валюты/);
  assert.match(body.innerHTML, /data-rim-nav="rimOpenExchanges"/);
  assert.match(body.innerHTML, /data-rim-nav="rimOpenBanks"/);
  assert.match(body.innerHTML, /data-rim-nav="rimOpenRcb"/);
  assert.match(body.innerHTML, /Ключевая ставка, резервные нормативы и решения/);
  assert.match(body.innerHTML, /data-rim-nav="rimOpenRinChat"/);
  assert.match(body.innerHTML, /Русская Императорская Нейросеть/);
  assert.match(body.innerHTML, /data-rim-nav="rimOpenFinance"/);
  assert.match(body.innerHTML, /data-rim-nav="rimOpenExchanges"/);
  assert.match(body.innerHTML, /data-rim-nav="rimOpenBanks"/);
  assert.doesNotMatch(body.innerHTML, /Ассигнационный рынок|Экономика каналов|Пермская биржа|Финансовая аналитика|Императорская финансовая панель/);
  const financialTiles = body.innerHTML.match(/data-rim-nav="rimOpen(?:Finance|Currencies|Exchanges|Banks|Rcb)"/g) || [];
  assert.equal(financialTiles.length, 5);
  assert.doesNotMatch(body.innerHTML, /data-rim-nav="undefined"/);
});


test('secondary navigation updates aria-current across all five primary destinations', () => {
  const tabs = new Map();
  for (const id of ['tabChats', 'tabChannels', 'tabMusic', 'tabMoreFull', 'tabToolsFull']) {
    tabs.set(id, {
      attributes: {},
      setAttribute(name, value) { this.attributes[name] = value; },
      removeAttribute(name) { delete this.attributes[name]; },
      classList: { add() {}, remove() {} }
    });
  }
  const section = {
    classList: { toggle() {} },
    style: {},
    querySelector() { return { innerHTML: '', querySelectorAll() { return []; } }; }
  };
  const sections = new Map([
    ['toolsSection', section],
    ['moreSection', section],
    ['chatsSection', section],
    ['feedSection', section],
    ['channelsSection', section],
    ['musicSection', section]
  ]);
  const documentRef = {
    getElementById(id) { return tabs.get(id) || sections.get(id) || null; },
    querySelector() { return null; },
    createElement() { return section; }
  };
  const controller = new NavigationPagesController({ documentRef, windowRef: { isImperator: () => false } });

  controller.openTools();
  assert.equal(tabs.get('tabToolsFull').attributes['aria-current'], 'page');
  assert.equal(tabs.get('tabChats').attributes['aria-current'], undefined);
  assert.equal(tabs.get('tabMoreFull').attributes['aria-current'], undefined);

  controller.openMore();
  assert.equal(tabs.get('tabMoreFull').attributes['aria-current'], 'page');
  assert.equal(tabs.get('tabToolsFull').attributes['aria-current'], undefined);
});
