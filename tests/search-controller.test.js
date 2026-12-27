import test from 'node:test';
import assert from 'node:assert/strict';
import { SearchController } from '../src/application/search-controller.js';

test('open paints search page shell', () => {
  const pages = [];
  const documentRef = {
    getElementById() { return null; },
    querySelectorAll() { return []; }
  };
  const controller = new SearchController({
    client: {},
    documentRef,
    windowRef: {},
    openPage: (title, html) => pages.push({ title, html })
  });
  controller.open();
  assert.equal(pages[0].title, 'Поиск в РИМе');
  assert.match(pages[0].html, /rimSearchInput/);
  assert.match(pages[0].html, /data-rim-search-kind="users"/);
  assert.match(pages[0].html, /data-rim-search-kind="messages"/);
  controller.dispose();
});

test('run renders empty state for short query', async () => {
  const out = { innerHTML: '' };
  const documentRef = {
    getElementById(id) {
      if (id === 'rimSearchResults') return out;
      if (id === 'rimSearchInput') return { value: 'a' };
      return null;
    },
    querySelectorAll() { return []; }
  };
  const controller = new SearchController({
    client: {},
    documentRef,
    windowRef: {}
  });
  await controller.run();
  assert.match(out.innerHTML, /не менее двух/);
  controller.dispose();
});


test('search reuses signed avatar URLs across repeated queries', async () => {
  const out = { innerHTML: '', addEventListener() {}, removeEventListener() {}, contains() { return true; } };
  const input = { value: 'alex' };
  const documentRef = {
    getElementById(id) { return id === 'rimSearchResults' ? out : id === 'rimSearchInput' ? input : null; },
    querySelectorAll() { return []; }
  };
  let signedUrlCalls = 0;
  let activeUserId = 'me';
  const query = {
    select() { return this; },
    or() { return this; },
    limit() { return Promise.resolve({ data: [{ id: 'u1', username: 'alex', display_name: 'Alex', avatar_path: 'avatars/alex.png' }], error: null }); }
  };
  const client = {
    from(table) { assert.equal(table, 'profiles'); return query; },
    storage: { from(bucket) {
      assert.equal(bucket, 'avatars');
      return { async createSignedUrl(path, ttl) {
        signedUrlCalls += 1;
        assert.equal(path, 'avatars/alex.png');
        assert.equal(ttl, 3600);
        return { data: { signedUrl: 'https://signed.example/avatar' }, error: null };
      } };
    } }
  };
  const controller = new SearchController({ client, documentRef, windowRef: {}, getUser: () => ({ id: activeUserId }) });
  controller.kind = 'users';
  await controller.run();
  await controller.run();
  assert.equal(signedUrlCalls, 1);
  activeUserId = 'other-account';
  await controller.run();
  assert.equal(signedUrlCalls, 2);
  assert.match(out.innerHTML, /signed\.example\/avatar/);
  controller.dispose();
});


test('public group search excludes secret and E2E-required conversations', async () => {
  const out = { innerHTML: '', addEventListener() {}, removeEventListener() {}, contains() { return true; } };
  const input = { value: 'public' };
  const rows = [
    { id: 'public-group', title: 'Public group', is_private: false, is_secret: false, e2e_mode: 'off' },
    { id: 'secret-group', title: 'Secret group', is_private: false, is_secret: true, e2e_mode: 'off' },
    { id: 'e2e-group', title: 'E2E group', is_private: false, is_secret: false, e2e_mode: 'required' }
  ];
  const query = {
    select() { return this; },
    eq() { return this; },
    ilike() { return this; },
    limit: async () => ({ data: rows, error: null })
  };
  const controller = new SearchController({
    client: { from(table) { assert.equal(table, 'conversations'); return query; } },
    documentRef: {
      getElementById(id) { return id === 'rimSearchResults' ? out : id === 'rimSearchInput' ? input : null; }
    },
    windowRef: {},
    getUser: () => ({ id: 'viewer' })
  });
  controller.kind = 'groups';
  await controller.run();

  assert.match(out.innerHTML, /Public group/);
  assert.doesNotMatch(out.innerHTML, /Secret group|E2E group/);
  controller.dispose();
});

test('signed avatar response is discarded after account switch and does not repopulate cache', async () => {
  let activeUserId = 'account-a';
  let releaseAvatar;
  let markAvatarStarted;
  const avatarStarted = new Promise(resolve => { markAvatarStarted = resolve; });
  const out = { innerHTML: '', addEventListener() {}, removeEventListener() {}, contains() { return true; } };
  const input = { value: 'alex' };
  const query = {
    select() { return this; },
    or() { return this; },
    limit: async () => ({
      data: [{ id: 'u1', username: 'alex', display_name: 'Alex', avatar_path: 'avatars/alex.png' }],
      error: null
    })
  };
  const controller = new SearchController({
    client: {
      from: () => query,
      storage: { from: () => ({
        createSignedUrl: () => {
          markAvatarStarted();
          return new Promise(resolve => { releaseAvatar = resolve; });
        }
      }) }
    },
    documentRef: {
      getElementById(id) { return id === 'rimSearchResults' ? out : id === 'rimSearchInput' ? input : null; }
    },
    windowRef: {},
    getUser: () => ({ id: activeUserId })
  });
  controller.kind = 'users';
  const pending = controller.run();
  await avatarStarted;
  activeUserId = 'account-b';
  releaseAvatar({ data: { signedUrl: 'https://signed.example/stale' }, error: null });
  await pending;

  assert.match(out.innerHTML, /Учётная запись изменилась/);
  assert.equal(controller.avatarUrlCache.size, 0);
  controller.dispose();
});

test('setKind remains safe when the browser window is unavailable', () => {
  const controller = new SearchController({
    client: {},
    documentRef: { querySelectorAll: () => [] },
    windowRef: null
  });
  controller.setKind('groups');
  assert.equal(controller.kind, 'groups');
  controller.dispose();
});
