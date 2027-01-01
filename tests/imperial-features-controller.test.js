import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { ImperialFeaturesController } from '../src/application/imperial-features-controller.js';

test('imperial member card escapes registration number and delegates close action', async () => {
  let html = '';
  let clickHandler = null;
  let closed = 0;
  const root = { addEventListener(type, handler) { if (type === 'click') clickHandler = handler; } };
  const document = { getElementById: id => id === 'modalRoot' ? root : null };
  const controller = new ImperialFeaturesController({
    client: { from() { return { select() { return this; }, eq() { return this; }, maybeSingle: async () => ({ data: { username: 'captain', display_name: 'Captain', member_number: '<img src=x onerror=alert(1)>', created_at: '2026-01-01' }, error: null }) }; } },
    getUser: () => ({ id: 'u1' }),
    showModal: value => { html = value; },
    windowRef: { document, closeModal: () => { closed += 1; } }
  });
  await controller.openMemberCard();
  assert.match(html, /&lt;img src=x onerror=alert\(1\)&gt;/);
  assert.doesNotMatch(html, /<img src=x onerror=alert\(1\)>/);
  assert.doesNotMatch(html, /onclick=/i);
  assert.equal(typeof clickHandler, 'function');
  clickHandler({ target: { closest: selector => selector === '[data-rim-imperial-close]' ? {} : null } });
  assert.equal(closed, 1);
});

test('imperial notification settings use a delegated close action', () => {
  let html = '';
  let clickHandler = null;
  let closed = 0;
  const root = { addEventListener(type, handler) { if (type === 'click') clickHandler = handler; } };
  const controller = new ImperialFeaturesController({
    showModal: value => { html = value; },
    windowRef: { document: { getElementById: id => id === 'modalRoot' ? root : null }, closeModal: () => { closed += 1; } }
  });
  controller.openNotificationSettings();
  assert.doesNotMatch(html, /onclick=/i);
  clickHandler({ target: { closest: selector => selector === '[data-rim-imperial-close]' ? {} : null } });
  assert.equal(closed, 1);
});


test('imperial features use the injected user port instead of window state', () => {
  const source = fs.readFileSync(new URL('../src/application/imperial-features-controller.js', import.meta.url), 'utf8');
  assert.match(source, /return user && typeof user\.id === ["']string["']/);
  assert.doesNotMatch(source, /this\.window\?\.currentUser/);
});

test('imperial global routes restore prior owners and release delegated listeners on disposal', async () => {
  const handlers = new Map();
  const root = {
    dataset: {},
    addEventListener(type, handler) {
      const current = handlers.get(type) || new Set();
      current.add(handler);
      handlers.set(type, current);
    },
    removeEventListener(type, handler) {
      handlers.get(type)?.delete(handler);
    }
  };
  const previousMemberCard = () => 'previous-member';
  const previousSettings = () => 'previous-settings';
  const win = {
    document: { getElementById: id => id === 'modalRoot' ? root : null },
    openMemberCard: previousMemberCard,
    openNotificationSettings: previousSettings
  };
  const controller = new ImperialFeaturesController({
    client: {
      from() {
        return {
          select() { return this; },
          order() { return this; },
          limit: async () => ({ data: [], error: null })
        };
      }
    },
    getUser: () => ({ id: 'u1' }),
    showModal: () => {},
    windowRef: win
  });
  assert.equal(controller.bindGlobals(), true);
  assert.notEqual(win.openMemberCard, previousMemberCard);
  assert.notEqual(win.openNotificationSettings, previousSettings);
  await controller.openBulletinBoard();
  assert.equal(handlers.get('click')?.size, 2);
  assert.equal(root.dataset.rimBulletinBound, '1');

  controller.dispose();
  assert.equal(win.openMemberCard, previousMemberCard);
  assert.equal(win.openNotificationSettings, previousSettings);
  assert.equal(handlers.get('click')?.size, 0);
  assert.equal(root.dataset.rimBulletinBound, undefined);
});

test('imperial bulletin listeners move cleanly when the modal root is replaced', async () => {
  const makeRoot = () => {
    const listeners = new Set();
    return {
      dataset: {},
      listeners,
      addEventListener(type, handler) { if (type === 'click') listeners.add(handler); },
      removeEventListener(type, handler) { if (type === 'click') listeners.delete(handler); }
    };
  };
  let root = makeRoot();
  const controller = new ImperialFeaturesController({
    client: {
      from() {
        return {
          select() { return this; },
          order() { return this; },
          limit: async () => ({ data: [], error: null })
        };
      }
    },
    getUser: () => ({ id: 'u1' }),
    showModal: () => {},
    windowRef: { document: { getElementById: id => id === 'modalRoot' ? root : null } }
  });
  await controller.openBulletinBoard();
  const previousRoot = root;
  assert.equal(previousRoot.listeners.size, 2);
  root = makeRoot();
  await controller.openBulletinBoard();
  assert.equal(previousRoot.listeners.size, 0);
  assert.equal(previousRoot.dataset.rimBulletinBound, undefined);
  assert.equal(root.listeners.size, 2);
  controller.dispose();
  assert.equal(root.listeners.size, 0);
});
