import test from 'node:test';
import assert from 'node:assert/strict';
import { MCPConnectionController } from '../src/application/mcp-connection-controller.js';

class FakeModal {
  constructor() {
    this.listeners = {};
    this.tokenHost = { hidden: true, innerHTML: '', textContent: '' };
    this.connectionsHost = { innerHTML: '' };
  }
  addEventListener(type, handler) { this.listeners[type] = handler; }
  removeEventListener(type, handler) {
    if (this.listeners[type] === handler) delete this.listeners[type];
  }
  querySelector(selector) {
    if (selector === '[data-mcp-token]') return this.tokenHost;
    if (selector === '[data-mcp-connections]') return this.connectionsHost;
    if (selector === '[data-mcp-token-value]') return null;
    return null;
  }
}

function deferred() {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { promise, resolve };
}

test('late MCP token rotation cannot reveal a token in a newly opened settings modal', async () => {
  const rotation = deferred();
  const documentRef = {
    currentModal: null,
    querySelector() { return this.currentModal; }
  };
  const windowRef = {
    showModal() { documentRef.currentModal = new FakeModal(); },
    closeModal() {},
    confirm() { return true; }
  };
  const service = {
    list: async () => [],
    rotate: () => rotation.promise
  };
  const controller = new MCPConnectionController({ service, documentRef, windowRef });
  controller.open();
  await new Promise(resolve => setImmediate(resolve));
  const firstModal = documentRef.currentModal;
  const rotateButton = { dataset: { mcpAction: 'rotate', connectionId: 'connection-1' }, disabled: false };
  const pending = firstModal.listeners.click({ target: { closest: () => rotateButton } });

  controller.dispose();
  controller.open();
  await new Promise(resolve => setImmediate(resolve));
  const secondModal = documentRef.currentModal;

  rotation.resolve({ token: 'rim_mcp_old_modal_token' });
  await pending;

  assert.equal(secondModal.tokenHost.hidden, true);
  assert.equal(secondModal.tokenHost.innerHTML, '');
  assert.equal(secondModal.tokenHost.textContent, '');
  assert.equal(firstModal.tokenHost.hidden, true, 'disposed modal must not retain a revealed token');
});

test('MCP modal disposal invalidates an in-flight connection refresh', async () => {
  const listing = deferred();
  let calls = 0;
  const documentRef = {
    currentModal: null,
    querySelector() { return this.currentModal; }
  };
  const windowRef = { showModal() { documentRef.currentModal = new FakeModal(); } };
  const service = {
    list() {
      calls += 1;
      return calls === 1 ? listing.promise : Promise.resolve([]);
    }
  };
  const controller = new MCPConnectionController({ service, documentRef, windowRef });
  controller.open();
  await new Promise(resolve => setImmediate(resolve));
  const oldModal = documentRef.currentModal;
  controller.dispose();
  controller.open();
  await new Promise(resolve => setImmediate(resolve));
  const currentModal = documentRef.currentModal;
  const currentHtml = currentModal.connectionsHost.innerHTML;

  listing.resolve([{ id: 'old', name: 'Old account connection', scopes: [], expires_at: '2099-01-01T00:00:00Z' }]);
  await new Promise(resolve => setImmediate(resolve));

  assert.equal(currentModal.connectionsHost.innerHTML, currentHtml);
  assert.equal(oldModal.connectionsHost.innerHTML, '<div class="rim-mcp-empty">Загрузка подключений…</div>');
});
