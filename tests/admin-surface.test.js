import test from 'node:test';
import assert from 'node:assert/strict';
import { bindAdminSurface } from '../src/composition/admin-surface.js';

test('admin panel renders data actions and dispatches delegated events without inline handlers', async () => {
  const handlers = new Map(); let body = ''; let closed = 0; let ads = null; let searched = 0;
  const document = {
    addEventListener(type, handler) { handlers.set(type, handler); },
    removeEventListener(type, handler) { if (handlers.get(type) === handler) handlers.delete(type); },
    getElementById() { return null; }, querySelector() { return null; }
  };
  const windowRef = { document, fullPage(_title, value) { body = value; }, rimClosePage() { closed += 1; } };
  const lifecycle = { callbacks: [], add(fn) { this.callbacks.push(fn); } };
  const client = { from() { return { select() { return this; }, eq() { return this; }, maybeSingle: async () => ({ data: { role: 'superadmin' }, error: null }) }; } };
  bindAdminSurface({ client, getUser: () => ({ id: 'u1' }), notify() {}, logger: {}, documentRef: document, windowRef, lifecycle });
  windowRef.rimToggleAds = value => { ads = value; };
  windowRef.rimFindAdChannels = () => { searched += 1; };
  await windowRef.rimAdmin();
  assert.doesNotMatch(body, /\\sonclick\\s*=|\\sonchange\\s*=|\\soninput\\s*=/i);
  assert.match(body, /data-rim-admin-action="save-ad"/);
  assert.match(body, /data-rim-admin-change="ads-enabled"/);
  assert.match(body, /data-rim-admin-input="ad-channel-search"/);
  handlers.get('click')({ target: { closest: selector => selector === '[data-rim-admin-action]' ? { dataset: { rimAdminAction: 'close-page' } } : null } });
  handlers.get('change')({ target: { closest: selector => selector === '[data-rim-admin-change="ads-enabled"]' ? { checked: true } : null } });
  handlers.get('input')({ target: { closest: selector => selector === '[data-rim-admin-input="ad-channel-search"]' ? {} : null } });
  assert.equal(closed, 1); assert.equal(ads, true); assert.equal(searched, 1);
  lifecycle.callbacks.forEach(fn => fn());
  assert.equal(handlers.size, 0);
});
