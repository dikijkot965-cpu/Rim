import test from 'node:test';
import assert from 'node:assert/strict';
import { bindCommunityCreationSurface } from '../src/composition/community-creation-surface.js';

function harness(commandResult) {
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
      if (commandResult?.ok) win.closeModal(); // mirrors the production command adapter contract
      return commandResult;
    }
  };
  bindCommunityCreationSurface({
    groupCommands, channelCommands: {}, documentRef: doc, windowRef: win,
    lifecycle: { add() {} }, notify() {},
    logger: { info() {}, warn() {}, error() {} }
  });
  return {
    open: () => win.rimOpenCommunityCreate(),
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
    get modalMarkup() { return modalMarkup; }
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
