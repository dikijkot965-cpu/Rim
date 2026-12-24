import test from 'node:test';
import assert from 'node:assert/strict';
import { ViewportController } from '../src/application/viewport-controller.js';

test('viewport controller tracks Android visual viewport height and top offset', () => {
  const values = new Map();
  const removed = [];
  const root = { style: {
    setProperty(key, value) { values.set(key, value); },
    removeProperty(key) { removed.push(key); values.delete(key); }
  } };
  const vvListeners = new Map();
  const winListeners = new Map();
  const input = { addEventListener() {}, removeEventListener() {} };
  const doc = { documentElement: root, activeElement: null, getElementById: id => id === 'messageInput' ? input : null };
  const vv = {
    height: 480,
    offsetTop: 18,
    addEventListener(name, fn) { vvListeners.set(name, fn); },
    removeEventListener(name) { vvListeners.delete(name); }
  };
  const win = {
    visualViewport: vv,
    innerHeight: 900,
    addEventListener(name, fn) { winListeners.set(name, fn); },
    removeEventListener(name) { winListeners.delete(name); },
    setTimeout(fn) { fn(); },
    requestAnimationFrame(fn) { fn(); }
  };
  const controller = new ViewportController({ documentRef: doc, windowRef: win });
  controller.install();
  assert.equal(values.get('--app-height'), '480px');
  assert.equal(values.get('--app-offset-top'), '18px');
  vv.height = 410;
  vv.offsetTop = 24;
  controller.update();
  assert.equal(values.get('--app-height'), '410px');
  assert.equal(values.get('--app-offset-top'), '24px');
  controller.dispose();
  assert.equal(vvListeners.size, 0);
  assert.equal(winListeners.size, 0);
  assert.ok(removed.includes('--app-height'));
  assert.ok(removed.includes('--app-offset-top'));
});


test('visual viewport resize and scroll events coalesce into one animation-frame update', () => {
  const frames = [];
  const writes = [];
  const properties = new Map();
  const style = {
    getPropertyValue: key => properties.get(key) || '',
    setProperty(key, value) { writes.push([key, value]); properties.set(key, value); },
    removeProperty(key) { properties.delete(key); }
  };
  const input = { addEventListener() {}, removeEventListener() {} };
  const messages = { scrollHeight: 600, scrollTop: 0, clientHeight: 500 };
  const documentRef = {
    activeElement: null,
    documentElement: { style },
    getElementById(id) { return id === 'messageInput' ? input : id === 'messages' ? messages : null; }
  };
  const viewportListeners = new Map();
  const visualViewport = {
    height: 520, offsetTop: 0,
    addEventListener(type, callback) { viewportListeners.set(type, callback); },
    removeEventListener() {}
  };
  const windowRef = {
    visualViewport, innerHeight: 800,
    requestAnimationFrame(callback) { frames.push(callback); return frames.length; },
    cancelAnimationFrame() {},
    addEventListener() {}, removeEventListener() {}
  };
  const controller = new ViewportController({ documentRef, windowRef });
  controller.install();
  const initialWrites = writes.length;

  viewportListeners.get('resize')();
  viewportListeners.get('scroll')();
  assert.equal(frames.length, 1);
  frames.shift()();
  assert.equal(writes.length, initialWrites, 'unchanged CSS viewport variables should not be rewritten');
  controller.dispose();
});

test('viewport update does not move a user who is reading older messages', () => {
  const properties = new Map();
  const style = {
    getPropertyValue: key => properties.get(key) || '',
    setProperty: (key, value) => properties.set(key, value),
    removeProperty: key => properties.delete(key)
  };
  const input = {};
  const messages = { scrollHeight: 1200, scrollTop: 100, clientHeight: 400 };
  const documentRef = {
    activeElement: input,
    documentElement: { style },
    getElementById: id => id === 'messageInput' ? input : id === 'messages' ? messages : null
  };
  const windowRef = {
    innerHeight: 600, visualViewport: { height: 600, offsetTop: 0 },
    requestAnimationFrame(callback) { callback(); return 1; },
    addEventListener() {}, removeEventListener() {}
  };
  const controller = new ViewportController({ documentRef, windowRef });
  controller.update();
  assert.equal(messages.scrollTop, 100);
  controller.dispose();
});


test('visual viewport panning never changes the message timeline scroll position', () => {
  const values = new Map();
  const style = {
    getPropertyValue: key => values.get(key) || '',
    setProperty: (key, value) => values.set(key, value),
    removeProperty: key => values.delete(key)
  };
  const inputListeners = new Map();
  const input = {
    addEventListener(name, callback) { inputListeners.set(name, callback); },
    removeEventListener(name) { inputListeners.delete(name); }
  };
  const messages = { scrollHeight: 1400, scrollTop: 180, clientHeight: 500 };
  const documentRef = {
    activeElement: input,
    documentElement: { style },
    getElementById: id => id === 'messageInput' ? input : id === 'messages' ? messages : null
  };
  const viewportListeners = new Map();
  const visualViewport = {
    height: 520, offsetTop: 12,
    addEventListener(name, callback) { viewportListeners.set(name, callback); },
    removeEventListener(name) { viewportListeners.delete(name); }
  };
  const windowRef = {
    innerHeight: 800, visualViewport,
    requestAnimationFrame(callback) { callback(); return 1; },
    addEventListener() {}, removeEventListener() {}
  };
  const controller = new ViewportController({ documentRef, windowRef });
  controller.install();
  viewportListeners.get('scroll')();
  assert.equal(messages.scrollTop, 180);
  assert.equal(values.get('--app-offset-top'), '12px');
  controller.dispose();
});
