import test from 'node:test';
import assert from 'node:assert/strict';
import { TabbarController } from '../src/application/tabbar-controller.js';

function createHarness() {
  const elements = new Map();
  const children = [];
  const bar = {
    appendChild(node) {
      if (node.parentNode) node.parentNode.removeChild(node);
      children.push(node);
      node.parentNode = this;
      return node;
    },
    insertBefore(node, reference) {
      if (node.parentNode) node.parentNode.removeChild(node);
      const index = children.indexOf(reference);
      children.splice(index < 0 ? children.length : index, 0, node);
      node.parentNode = this;
      return node;
    },
    removeChild(node) {
      const index = children.indexOf(node);
      if (index >= 0) children.splice(index, 1);
      node.parentNode = null;
    }
  };
  function element(tag) {
    const node = {
      tagName: tag.toUpperCase(), parentNode: null, nextElementSibling: null,
      classList: { add() {} }, remove() { this.parentNode?.removeChild(this); },
      setAttribute() {}
    };
    Object.defineProperty(node, 'nextElementSibling', {
      get() {
        const index = children.indexOf(node);
        return index >= 0 ? children[index + 1] || null : null;
      }
    });
    return node;
  }
  const doc = {
    head: { appendChild(node) { elements.set(node.id, node); } },
    documentElement: {},
    querySelector(selector) { return selector === '.tabbar' ? bar : null; },
    getElementById(id) { return elements.get(id) || null; },
    createElement(tag) {
      const node = element(tag);
      Object.defineProperty(node, 'id', { get() { return this._id; }, set(value) { this._id = value; elements.set(value, this); } });
      return node;
    }
  };
  const timeouts = new Map();
  let nextTimer = 0;
  let loadHandler = null;
  let disconnected = 0;
  class Observer {
    constructor(callback) { this.callback = callback; }
    observe() {}
    disconnect() { disconnected += 1; }
  }
  const win = {
    MutationObserver: Observer,
    setTimeout(callback) { const id = ++nextTimer; timeouts.set(id, callback); return id; },
    clearTimeout(id) { timeouts.delete(id); },
    addEventListener(type, handler) { if (type === 'load') loadHandler = handler; },
    removeEventListener(type, handler) { if (type === 'load' && loadHandler === handler) loadHandler = null; },
    openMorePage() {}, openToolsPage() {}
  };
  return { doc, win, bar, children, timeouts, observerFactory: h.observerFactory, get disconnected() { return disconnected; }, get loadHandler() { return loadHandler; } };
}

test('tabbar start is idempotent and dispose releases lifecycle resources', () => {
  const h = createHarness();
  const controller = new TabbarController({ documentRef: h.doc, windowRef: h.win, observerFactory: Observer });
  controller.start();
  assert.equal(h.children.length, 2);
  assert.equal(h.timeouts.size, 6);
  assert.equal(typeof h.loadHandler, 'function');
  controller.start();
  assert.equal(h.timeouts.size, 6);
  assert.equal(h.children[0].id, 'tabMoreFull');
  assert.equal(h.children[1].id, 'tabToolsFull');
  controller.dispose();
  assert.equal(h.timeouts.size, 0);
  assert.equal(h.loadHandler, null);
  assert.equal(h.disconnected, 1);
  controller.dispose();
  assert.equal(h.disconnected, 1);
});

test('install returns false when the tabbar is absent', () => {
  const h = createHarness();
  h.doc.querySelector = () => null;
  const controller = new TabbarController({ documentRef: h.doc, windowRef: h.win });
  assert.equal(controller.install(), false);
});
