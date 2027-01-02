import test from 'node:test';
import assert from 'node:assert/strict';
import { bindFeaturesSurface } from '../src/composition/features-surface.js';

function fakeNode() {
  return {
    style: {},
    classList: { toggle() {}, add() {}, remove() {}, contains: () => false },
    dataset: {},
    value: '',
    hidden: false,
    paused: true,
    addEventListener() {},
    setAttribute() {},
    removeAttribute() {},
    append() {},
    appendChild() {},
    replaceChildren() {},
    querySelector: () => fakeNode(),
    querySelectorAll: () => [],
    contains: () => false
  };
}

function fakeDocument() {
  const musicSection = fakeNode();
  return {
    createElement: () => fakeNode(),
    getElementById: id => id === 'musicSection' ? musicSection : null,
    body: { append() {} }
  };
}

test('features surface restores its prior browser routes on teardown', async () => {
  const prior = {
    loadMusic: () => 'prior-load',
    rimOpenMusic: () => 'prior-open',
    uploadMusic: () => 'prior-upload',
    rimOpenWriter: () => 'prior-writer',
    rimSaveDocument: () => 'prior-save',
    rimNewDocument: () => 'prior-new',
    rimSelectDocument: () => 'prior-select',
    rimWriterBack: () => 'prior-back',
    openFavorites: () => 'prior-favorites',
    rimSaveMessageToFavorites: () => 'prior-message',
    __RIM_FEATURES_SURFACE_OWNED: false
  };
  const windowRef = { ...prior };
  const cleanups = [];
  const documentRef = fakeDocument();
  const previousDocument = globalThis.document;
  globalThis.document = documentRef;

  const surface = bindFeaturesSurface({
    client: {},
    getUser: () => ({ id: 'user-1' }),
    getMessages: () => [],
    documentRef,
    windowRef,
    lifecycle: { add: cleanup => cleanups.push(cleanup) },
    logger: { info() {} }
  });

  assert.ok(surface.writer);
  assert.ok(surface.favorites);
  assert.ok(surface.music);
  assert.equal(cleanups.length, 1);
  assert.notEqual(windowRef.loadMusic, prior.loadMusic);
  assert.equal(windowRef.__RIM_FEATURES_SURFACE_OWNED, true);
  let favoritesOverlayRemoved = false;
  surface.favorites.root = { remove() { favoritesOverlayRemoved = true; } };
  if (previousDocument === undefined) delete globalThis.document;
  else globalThis.document = previousDocument;

  await cleanups[0]();
  assert.equal(favoritesOverlayRemoved, true, 'surface teardown removes the Favorites overlay');
  assert.equal(surface.favorites.root, null);
  for (const key of Object.keys(prior)) assert.equal(windowRef[key], prior[key], key);
});

test('features surface teardown does not overwrite a route installed by a later owner', async () => {
  const windowRef = {};
  const cleanups = [];
  const documentRef = fakeDocument();
  const previousDocument = globalThis.document;
  globalThis.document = documentRef;
  bindFeaturesSurface({
    client: {},
    getUser: () => ({ id: 'user-1' }),
    getMessages: () => [],
    documentRef,
    windowRef,
    lifecycle: { add: cleanup => cleanups.push(cleanup) },
    logger: { info() {} }
  });

  if (previousDocument === undefined) delete globalThis.document;
  else globalThis.document = previousDocument;
  const laterOwner = () => 'later-owner';
  windowRef.loadMusic = laterOwner;
  await cleanups[0]();
  assert.equal(windowRef.loadMusic, laterOwner);
  assert.equal(windowRef.rimOpenMusic, undefined);
  assert.equal(windowRef.__RIM_FEATURES_SURFACE_OWNED, undefined);
});

test('nested features surfaces restore the live parent after out-of-order teardown', async () => {
  const priorRoute = () => 'prior-route';
  const windowRef = { loadMusic: priorRoute, __RIM_FEATURES_SURFACE_OWNED: false };
  const cleanups = [];
  const documentRef = fakeDocument();
  const previousDocument = globalThis.document;
  globalThis.document = documentRef;

  bindFeaturesSurface({
    client: {},
    getUser: () => ({ id: 'user-1' }),
    getMessages: () => [],
    documentRef,
    windowRef,
    lifecycle: { add: cleanup => cleanups.push(cleanup) },
    logger: { info() {} }
  });
  const firstOwner = windowRef.loadMusic;

  bindFeaturesSurface({
    client: {},
    getUser: () => ({ id: 'user-1' }),
    getMessages: () => [],
    documentRef,
    windowRef,
    lifecycle: { add: cleanup => cleanups.push(cleanup) },
    logger: { info() {} }
  });
  const secondOwner = windowRef.loadMusic;

  if (previousDocument === undefined) delete globalThis.document;
  else globalThis.document = previousDocument;

  assert.notEqual(firstOwner, secondOwner);
  assert.equal(windowRef.__RIM_FEATURES_SURFACE_OWNED, true);

  cleanups[0]();
  assert.equal(windowRef.loadMusic, secondOwner, 'disposing the parent must not overwrite the child route');
  assert.equal(windowRef.__RIM_FEATURES_SURFACE_OWNED, true, 'the child must retain the ownership marker');

  await cleanups[1]();
  assert.equal(windowRef.loadMusic, priorRoute);
  assert.equal(windowRef.__RIM_FEATURES_SURFACE_OWNED, false);
});

test('features surface teardown disposes writer and music resources', async () => {
  const windowRef = {};
  const cleanups = [];
  const documentRef = fakeDocument();
  const previousDocument = globalThis.document;
  globalThis.document = documentRef;
  const surface = bindFeaturesSurface({
    client: {},
    getUser: () => ({ id: 'user-1' }),
    getMessages: () => [],
    documentRef,
    windowRef,
    lifecycle: { add: cleanup => cleanups.push(cleanup) },
    logger: { info() {} }
  });

  let writerDisposed = false;
  let musicDisposed = false;
  let musicRootRemoved = false;
  surface.writer.dispose = async () => { writerDisposed = true; };
  surface.music.dispose = () => { musicDisposed = true; };
  surface.music.root.remove = () => { musicRootRemoved = true; };

  if (previousDocument === undefined) delete globalThis.document;
  else globalThis.document = previousDocument;
  await cleanups[0]();

  assert.equal(writerDisposed, true);
  assert.equal(musicDisposed, true);
  assert.equal(musicRootRemoved, true);
});

test('favorites activity changes only after the message is persisted', async () => {
  const activity = [];
  const cleanups = [];
  const documentRef = fakeDocument();
  const previousDocument = globalThis.document;
  globalThis.document = documentRef;
  const windowRef = {};
  const surface = bindFeaturesSurface({
    client: {},
    getUser: () => ({ id: 'user-1' }),
    getMessages: () => [{ id: 'message-1', body: 'hello' }],
    conversationList: {
      touchFavoritesActivity() { activity.push('touch'); },
      ensureFavoritesRow() { activity.push('ensure'); }
    },
    documentRef,
    windowRef,
    lifecycle: { add: cleanup => cleanups.push(cleanup) },
    logger: { info() {} }
  });

  surface.favorites.saveMessage = async () => false;
  await windowRef.rimSaveMessageToFavorites('message-1');
  assert.deepEqual(activity, []);

  surface.favorites.saveMessage = async () => true;
  await windowRef.rimSaveMessageToFavorites('message-1');
  assert.deepEqual(activity, ['touch', 'ensure']);

  if (previousDocument === undefined) delete globalThis.document;
  else globalThis.document = previousDocument;
  await cleanups[0]();
});
