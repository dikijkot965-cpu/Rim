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
    querySelectorAll(selector) { return selector === '[data-rim-nav]' ? [tile] : []; }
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
