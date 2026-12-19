import test from 'node:test';
import assert from 'node:assert/strict';
import { NavigationSectionController } from '../src/application/navigation-section-controller.js';

function element() {
  const values = new Set();
  return {
    hidden: false,
    style: {},
    attributes: {},
    classList: {
      add(name) { values.add(name); },
      remove(name) { values.delete(name); },
      toggle(name, force) {
        if (force === undefined ? !values.has(name) : force) values.add(name);
        else values.delete(name);
      },
      contains(name) { return values.has(name); }
    },
    setAttribute(name, value) { this.attributes[name] = value; },
    removeAttribute(name) { delete this.attributes[name]; }
  };
}

function fixture() {
  const ids = {};
  for (const name of ['chats', 'feed', 'channels', 'music']) {
    ids[name + 'Section'] = element();
    ids['tab' + name[0].toUpperCase() + name.slice(1)] = element();
  }
  for (const id of ['rimCreateHandle', 'rimCreateFab', 'moreSection', 'toolsSection', 'tabMoreFull', 'tabToolsFull', 'app', 'chatWindow']) {
    ids[id] = element();
  }
  const doc = { getElementById: id => ids[id] || null };
  return { ids, doc };
}

test('section navigation keeps selected state and aria-current in sync', () => {
  const { ids, doc } = fixture();
  const controller = new NavigationSectionController({ documentRef: doc, windowRef: {} });
  controller.show('channels');
  assert.equal(ids.channelsSection.classList.contains('hidden'), false);
  assert.equal(ids.chatsSection.classList.contains('hidden'), true);
  assert.equal(ids.tabChannels.classList.contains('selected'), true);
  assert.equal(ids.tabChannels.attributes['aria-current'], 'page');
  assert.equal(ids.tabChats.attributes['aria-current'], undefined);
  assert.equal(ids.rimCreateFab.hidden, true);
});

test('unknown section requests fall back to chats instead of hiding every section', () => {
  const { ids, doc } = fixture();
  const win = {};
  const controller = new NavigationSectionController({ documentRef: doc, windowRef: win });
  controller.show('missing-section');
  assert.equal(win.currentSection, 'chats');
  assert.equal(ids.chatsSection.classList.contains('hidden'), false);
  assert.equal(ids.tabChats.attributes['aria-current'], 'page');
  assert.equal(ids.rimCreateFab.hidden, false);
});
