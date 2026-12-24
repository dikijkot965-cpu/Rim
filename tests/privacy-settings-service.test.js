import test from 'node:test';
import assert from 'node:assert/strict';
import { PrivacySettingsService } from '../src/application/privacy-settings-service.js';

test('saveFromDom writes local preferences', async () => {
  const store = {};
  const service = new PrivacySettingsService({
    client: {
      from() {
        return {
          upsert: async () => ({ error: null }),
          update() { return { eq: async () => ({ error: null }) }; }
        };
      }
    },
    getUser: () => ({ id: 'u1' }),
    storage: {
      getItem(key) { return store[key] || null; },
      setItem(key, value) { store[key] = value; }
    },
    notify: () => {}
  });
  const result = await service.saveFromDom({ showOnline: false, allowForward: true, showRead: false });
  assert.equal(result.ok, true);
  const local = JSON.parse(store.rim_privacy_preferences_v1);
  assert.equal(local.showOnline, false);
  assert.equal(local.showRead, false);
  assert.equal(local.blurLastMessagePreviews, false);
});


test('blur preview preference is local, persistent and preserves other privacy values', () => {
  const store = {};
  const service = new PrivacySettingsService({
    getUser: () => null,
    storage: {
      getItem(key) { return store[key] || null; },
      setItem(key, value) { store[key] = value; }
    },
    notify: () => {}
  });
  service.writeLocal({ showOnline: false, allowForward: true, showRead: false });
  const updated = service.setBlurLastMessagePreviews(true);
  assert.equal(updated.blurLastMessagePreviews, true);
  assert.equal(updated.showOnline, false);
  assert.equal(updated.allowForward, true);
  assert.equal(updated.showRead, false);
  assert.equal(service.readLocal().blurLastMessagePreviews, true);
});

test('saving legacy privacy controls preserves a previously enabled local blur preference', async () => {
  const store = {};
  const service = new PrivacySettingsService({
    client: { from() { return { upsert: async () => ({ error: null }), update() { return { eq: async () => ({ error: null }) }; } }; } },
    getUser: () => ({ id: 'u1' }),
    storage: {
      getItem(key) { return store[key] || null; },
      setItem(key, value) { store[key] = value; }
    },
    notify: () => {}
  });
  service.setBlurLastMessagePreviews(true);
  await service.saveFromDom({ showOnline: true, allowForward: true, showRead: true });
  assert.equal(service.readLocal().blurLastMessagePreviews, true);
});
