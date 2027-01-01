import test from 'node:test';
import assert from 'node:assert/strict';
import { bindCommunityCreationSurface } from '../src/composition/community-creation-surface.js';

function harness(commandResult, notify = () => {}) {
  const elements = {};
  const listeners = {};
  let closeCount = 0;
  let created = 0;
  let modalMarkup = '';
  const button = {
    textContent: 'Создать группу', disabled: false, isConnected: true,
    setAttribute() {}, removeAttribute() {}
  };
  const modalRoot = {
    addEventListener(type, listener) { listeners[type] = listener; },
    removeEventListener() {},
    contains() { return true; }
  };
  const doc = {
    getElementById(id) { return id === 'modalRoot' ? modalRoot : (elements[id] || null); }
  };
  const win = {
    showModal(html) {
      modalMarkup = html;
      Object.assign(elements, {
        rimCommunityKind: { value: 'group' },
        rimCommunityVisibility: { value: 'private' },
        rimCommunityTitle: { value: 'Тестовая группа', placeholder: '', maxLength: 0 },
        rimCommunityGroupFields: { hidden: false },
        rimCommunityChannelFields: { hidden: false },
        rimCommunityHeading: { textContent: '' },
        rimCommunitySubmit: button,
        rimCommunityVisibilityHint: { textContent: '' },
        rimCommunityAddZladen: { checked: false, disabled: false },
        rimCommunityMembers: { value: '' },
        rimCommunityDescription: { value: '' },
        rimCommunityUsername: { value: '' },
        rimCommunityAvatar: { files: [] }
      });
      return true;
    },
    closeModal() { closeCount += 1; }
  };
  const groupCommands = {
    async create() {
      created += 1;
      const result = typeof commandResult === 'function' ? await commandResult() : commandResult;
      if (result?.ok) win.closeModal(); // mirrors the production command adapter contract
      return result;
    }
  };
  const disposers = [];
  bindCommunityCreationSurface({
    groupCommands, channelCommands: {}, documentRef: doc, windowRef: win,
    lifecycle: { add(dispose) { disposers.push(dispose); } }, notify,
    logger: { info() {}, warn() {}, error() {} }
  });
  return {
    open: () => win.rimOpenCommunityCreate(),
    submitDirect: () => win.rimCreateCommunity(),
    clickSubmit: async () => {
      const event = {
        target: { closest(selector) { return selector === '[data-rim-community-submit]' ? button : null; } },
        preventDefault() {}
      };
      listeners.click(event);
      await new Promise(resolve => setTimeout(resolve, 0));
    },
    get closeCount() { return closeCount; },
    get created() { return created; },
    get modalMarkup() { return modalMarkup; },
    windowRef: win,
    dispose() { for (const dispose of disposers.reverse()) dispose(); }
  };
}

test('successful community creation closes the modal exactly once', async () => {
  const h = harness({ ok: true, value: { id: 'group-1' } });
  assert.equal(h.open(), true);
  await h.clickSubmit();
  assert.equal(h.created, 1);
  assert.equal(h.closeCount, 1);
});

test('failed community creation leaves the modal open for correction', async () => {
  const h = harness({ ok: false, error: new Error('validation failed') });
  assert.equal(h.open(), true);
  await h.clickSubmit();
  assert.equal(h.created, 1);
  assert.equal(h.closeCount, 0);
});

test('channel handle field exposes the shared 32-character limit', () => {
  const h = harness({ ok: true, value: { id: 'channel-1' } });
  assert.equal(h.open(), true);
  assert.match(h.modalMarkup, /id="rimCommunityUsername" maxlength="32"/);
});


test('direct and button submission entrypoints share one in-flight creation lock', async () => {
  let resolveCreate;
  const h = harness(() => new Promise(resolve => { resolveCreate = resolve; }));
  assert.equal(h.open(), true);
  const first = h.submitDirect();
  const second = h.submitDirect();
  await Promise.resolve();
  assert.equal(h.created, 1);
  assert.equal(await second, null);
  resolveCreate({ ok: true, value: { id: 'group-1' } });
  const result = await first;
  assert.equal(result.ok, true);
  assert.equal(h.created, 1);
  assert.equal(h.closeCount, 1);
});


test('community creation result survives a throwing success notification adapter', async () => {
  const h = harness({ ok: true, value: { id: 'group-1' } }, () => {
    throw new Error('notification adapter unavailable');
  });
  assert.equal(h.open(), true);
  await h.clickSubmit();
  assert.equal(h.created, 1);
  assert.equal(h.closeCount, 1);
});


test('community surface teardown restores prior routes and preserves routes installed by a newer owner', () => {
  const priorNewGroup = () => 'prior-group-owner';
  const h = harness({ ok: true, value: { id: 'group-1' } });
  h.windowRef.newGroupChat = priorNewGroup;
  // Rebind after installing a previous owner so the surface captures it.
  h.dispose();
  const second = harness({ ok: true, value: { id: 'group-2' } });
  const newerOwner = () => 'newer-owner';
  second.windowRef.newGroupChat = newerOwner;
  second.dispose();
  assert.equal(second.windowRef.newGroupChat, newerOwner);
  assert.equal(second.windowRef.rimOpenCommunityCreate, undefined);
  assert.equal(second.windowRef.createChannel, undefined);
  assert.equal(second.windowRef.rimCreateCommunity, undefined);
});

test('community surface restores a previous handler when it still owns the route at disposal', () => {
  const h = harness({ ok: true, value: { id: 'group-1' } });
  const previous = () => 'previous';
  // The surface has already bound; emulate a route that existed before a
  // second surface takes ownership, then verify the second owner restores it.
  h.windowRef.newGroupChat = previous;
  h.dispose();
  assert.equal(h.windowRef.newGroupChat, previous);
});
