import test from 'node:test';
import assert from 'node:assert/strict';
import { MemberCardController } from '../src/application/member-card-controller.js';

test('member card closes through a delegated DOM action without inline JavaScript', async () => {
  let html = '';
  let clickHandler = null;
  let closed = 0;
  const modal = { addEventListener(type, handler) { if (type === 'click') clickHandler = handler; } };
  const root = { querySelector: selector => selector === '.modal' ? modal : null };
  const documentRef = { getElementById: id => id === 'modalRoot' ? root : null, querySelector: () => null };
  const controller = new MemberCardController({
    client: { from() { return { select() { return this; }, eq() { return this; }, maybeSingle: async () => ({ data: { username: 'captain', display_name: 'Captain', member_number: '42', created_at: '2026-01-01' }, error: null }) }; } },
    getUser: () => ({ id: 'u1' }),
    getProfile: () => null,
    showModal: value => { html = value; },
    windowRef: { document: documentRef, closeModal: () => { closed += 1; } }
  });
  const result = await controller.open();
  assert.equal(result.ok, true);
  assert.doesNotMatch(html, /onclick=/i);
  assert.match(html, /data-rim-member-card-action="close"/);
  assert.equal(typeof clickHandler, 'function');
  clickHandler({ target: { closest: selector => selector === '[data-rim-member-card-action="close"]' ? {} : null } });
  assert.equal(closed, 1);
});


test('member card renders an em dash instead of Invalid Date for malformed profile dates', async () => {
  let html = '';
  const controller = new MemberCardController({
    client: { from() { return { select() { return this; }, eq() { return this; }, maybeSingle: async () => ({ data: { username: 'captain', display_name: 'Captain', member_number: 42, created_at: 'not-a-date' }, error: null }) }; } },
    getUser: () => ({ id: 'u1' }),
    showModal: value => { html = value; },
    windowRef: { document: { getElementById: () => null, querySelector: () => null } }
  });
  const result = await controller.open();
  assert.equal(result.ok, true);
  assert.match(html, /В системе с —/);
  assert.doesNotMatch(html, /Invalid Date/);
});
