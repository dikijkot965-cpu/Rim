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
  assert.match(source, /return user && typeof user\\.id === 'string'/);
  assert.doesNotMatch(source, /this\.window\?\.currentUser/);
});

test('imperial globals binding safely no-ops without a browser window', () => {
  const controller = new ImperialFeaturesController({ windowRef: null });
  assert.equal(controller.bindGlobals(), false);
});

test('imperial bulletin moderation rejects unsupported statuses before database mutation', async () => {
  let writes = 0;
  let message = '';
  const controller = new ImperialFeaturesController({
    client: { from() { writes += 1; return {}; } },
    isImperator: () => true,
    notify: value => { message = value; },
    windowRef: null
  });
  await controller.moderateBulletin('post-1', 'pending');
  assert.equal(writes, 0);
  assert.match(message, /Некорректные параметры модерации/);
});

test('imperial bulletin board narrows malformed rows and escapes untrusted content', async () => {
  let html = '';
  const controller = new ImperialFeaturesController({
    client: {
      from() {
        return {
          select() { return this; },
          order() { return this; },
          limit: async () => ({
            data: [
              { id: 'post-1', title: '<img src=x>', body: '<script>bad()</script>', status: 'pending', author_id: 'u1', created_at: 'invalid-date' },
              null,
              'not-a-row'
            ],
            error: null
          })
        };
      }
    },
    getUser: () => ({ id: 'u1' }),
    showModal: value => { html = value; },
    windowRef: null
  });
  await controller.openBulletinBoard();
  assert.match(html, /&lt;img src=x&gt;/);
  assert.match(html, /&lt;script&gt;bad\(\)&lt;\/script&gt;/);
  assert.doesNotMatch(html, /<img src=x>/);
  assert.doesNotMatch(html, /<script>bad/);
  assert.match(html, /— · На модерации/);
});
