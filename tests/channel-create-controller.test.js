import test from 'node:test';
import assert from 'node:assert/strict';
import { renderChannelCreateForm, ChannelCreateController } from '../src/application/channel-create-controller.js';

test('ported channel creation form includes avatar, title, about, handle and privacy controls', () => {
  const html = renderChannelCreateForm();
  for (const field of ['rimChannelCreateAvatar', 'rimChannelCreateTitle', 'rimChannelCreateDescription', 'rimChannelCreateUsername', 'visibility', 'secret', 'data-rim-create-submit']) assert.ok(html.includes(field));
  assert.match(html, /accept="image\/jpeg,image\/png,image\/webp,image\/gif"/);
  assert.match(html, /maxlength="1000"/);
});

test('channel creation entry mounts and opens the adapted form', () => {
  const listeners = new Map();
  const button = { addEventListener: (name, fn) => listeners.set(name, fn), removeEventListener: name => listeners.delete(name), setAttribute() {}, id: 'rimOpenCreateChannel' };
  const section = { insertBefore() {}, querySelector: () => null };
  const documentRef = { getElementById: id => id === 'channelsSection' ? section : id === 'rimOpenCreateChannel' ? button : null, createElement: () => button };
  let modal = '';
  const controller = new ChannelCreateController({ commands: { create: async () => ({ ok: true }) }, documentRef, windowRef: { showModal: html => { modal = html; } } });
  assert.equal(controller.mount(), true);
  listeners.get('click')();
  assert.match(modal, /Создать канал/);
  controller.dispose();
  assert.equal(listeners.size, 0);
});

test('channel creation validates handles and avatar bounds before invoking the command', () => {
  const controller = new ChannelCreateController({ commands: { create: async () => ({ ok: true }) }, documentRef: {}, windowRef: {} });
  assert.match(controller.validate({ title: 'Новости', description: '', username: 'bad handle', avatarFile: null }), /Публичный адрес/);
  assert.match(controller.validate({ title: 'Новости', description: '', username: '', avatarFile: { type: 'image/png', size: 4 * 1024 * 1024 } }), /аватара/);
  assert.equal(controller.validate({ title: 'Новости', description: '', username: '', avatarFile: null }), null);
});
