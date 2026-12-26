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


test('readLocal normalizes malformed and non-object persisted values', () => {
  for (const raw of ['{broken', 'null', '[]', '"text"']) {
    const service = new PrivacySettingsService({
      storage: { getItem: () => raw, setItem() {} }
    });
    assert.deepEqual(service.readLocal(), {
      showOnline: true,
      allowForward: true,
      showRead: true,
      blurLastMessagePreviews: false
    });
  }
});

test('missing cloud client keeps the local projection and returns a controlled sync error', async () => {
  const store = {};
  const service = new PrivacySettingsService({
    getUser: () => ({ id: 'u1' }),
    storage: {
      getItem: key => store[key] || null,
      setItem: (key, value) => { store[key] = value; }
    },
    notify() {}
  });
  const result = await service.saveFromDom({ showOnline: false });
  assert.equal(result.ok, false);
  assert.match(result.error.message, /Supabase client/);
  assert.equal(JSON.parse(store.rim_privacy_preferences_v1).showOnline, false);
});

test('storage and logger failures do not mask a valid local privacy update', () => {
  const service = new PrivacySettingsService({
    storage: { getItem: () => null, setItem() { throw new Error('storage full'); } },
    logger: { warn() { throw new Error('logger failed'); } }
  });
  const result = service.writeLocal({ showOnline: false, allowForward: true, showRead: false });
  assert.equal(result.showOnline, false);
  assert.equal(result.showRead, false);
});

test('profile privacy sync failure reports partial cloud synchronization', async () => {
  const service = new PrivacySettingsService({
    client: {
      from(table) {
        if (table === 'user_settings') return { upsert: async () => ({ error: null }) };
        return { update() { return { eq: async () => ({ error: { message: 'profile denied' } }) }; } };
      }
    },
    getUser: () => ({ id: 'u1' }),
    notify() {}
  });
  const result = await service.saveFromDom({ showOnline: false });
  assert.equal(result.ok, true);
  assert.equal(result.value.synced, true);
  assert.equal(result.value.profileSynced, false);
  assert.match(result.value.warning, /profile denied/);
});
