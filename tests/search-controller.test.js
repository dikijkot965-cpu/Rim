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
