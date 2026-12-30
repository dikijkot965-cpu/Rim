import test from 'node:test';
import assert from 'node:assert/strict';
import { installRimMcpOAuthBridge } from '../src/application/rim-mcp-oauth-bridge.js';

function fakeNode(tag) {
  return {
    tagName: tag,
    children: [],
    listeners: {},
    attributes: {},
    disabled: false,
    append(...nodes) { this.children.push(...nodes); },
    setAttribute(name, value) { this.attributes[name] = value; },
    addEventListener(name, callback) { this.listeners[name] = callback; },
    remove() { this.removed = true; },
    querySelectorAll(selector) { return selector === 'button' ? this.children.filter(node => node.tagName === 'button') : []; },
    querySelector(selector) { return selector === '[data-rim-mcp-status]' ? this.children.flatMap(node => [node, ...(node.children || [])]).find(node => node.attributes?.['data-rim-mcp-status']) || null : null; }
  };
}

function requestPayload() {
  return {
    client_id: 'rim_client_' + 'A'.repeat(43),
    client_name: 'Grok',
    redirect_uri: 'https://grok.com/connectors-oauth-exchange-code/',
    state: 'test-state',
    code_challenge: 'A'.repeat(43),
    code_challenge_method: 'S256',
    resource: 'https://rim-studio-mcp-oauth.dikijkot965.workers.dev/mcp',
    scope: 'studio:read studio:write'
  };
}

test('RIM Auth MCP bridge stores the request, displays consent, and returns an OAuth redirect', async () => {
  const payload = requestPayload();
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const assigned = [];
  const nodes = [];
  const storageValues = new Map();
  let posted = null;
  const documentRef = {
    title: 'RIM',
    body: { append(node) { this.node = node; } },
    createElement(tag) { const node = fakeNode(tag); nodes.push(node); return node; }
  };
  const session = { access_token: 'rim-session-access-token', user: { id: 'user-1' } };
  const client = {
    auth: {
      async getSession() { return { data: { session } }; },
      onAuthStateChange() { return { data: { subscription: { unsubscribe() {} } } }; }
    }
  };
  const windowRef = {
    location: {
      href: 'https://dikijkot965-cpu.github.io/Rim/?rim_mcp_oauth=' + encoded,
      pathname: '/Rim/',
      search: '?rim_mcp_oauth=' + encoded,
      hash: '',
      assign(url) { assigned.push(url); }
    },
    history: { replaceState() {} },
    sessionStorage: {
      setItem(key, value) { storageValues.set(key, value); },
      getItem(key) { return storageValues.get(key) || null; },
      removeItem(key) { storageValues.delete(key); }
    },
    atob: globalThis.atob,
    fetch: async (url, init) => {
      posted = { url, init };
      return new Response(JSON.stringify({ redirectUrl: 'https://grok.com/connectors-oauth-exchange-code/?code=one-time&state=test-state' }), {
        status: 200, headers: { 'content-type': 'application/json' }
      });
    }
  };

  const bridge = installRimMcpOAuthBridge({ client, windowRef, documentRef, logger: { warn() {} } });
  assert.equal(bridge.active, true);
  assert.ok(storageValues.has('rim.mcp.oauth.request.v1'));
  await bridge.onAuthenticated(session);
  assert.ok(
    nodes.some(node => node.textContent === 'Адрес возврата кода: grok.com/connectors-oauth-exchange-code/'),
    'consent must show the callback host and path, not only the caller-supplied app label',
  );
  const approve = nodes.find(node => node.tagName === 'button' && node.textContent === 'Разрешить');
  assert.ok(approve, 'RIM consent approve button is rendered');
  approve.listeners.click();
  await new Promise(resolve => setImmediate(resolve));

  assert.equal(posted.url, 'https://rim-studio-mcp-oauth.dikijkot965.workers.dev/mcp/oauth/authorize/decision');
  assert.equal(posted.init.headers.authorization, 'Bearer rim-session-access-token');
  assert.equal(JSON.parse(posted.init.body).approve, true);
  assert.deepEqual(assigned, ['https://grok.com/connectors-oauth-exchange-code/?code=one-time&state=test-state']);
  assert.equal(storageValues.has('rim.mcp.oauth.request.v1'), false);
});

test('invalid PKCE request is not persisted as a RIM MCP authorization', () => {
  for (const bad of [
    { ...requestPayload(), code_challenge: 'short' },
    { ...requestPayload(), code_challenge: 'A'.repeat(44) }
  ]) {
    const encoded = Buffer.from(JSON.stringify(bad), 'utf8').toString('base64url');
    const storageValues = new Map();
    const windowRef = {
      location: { href: 'https://dikijkot965-cpu.github.io/Rim/?rim_mcp_oauth=' + encoded, pathname: '/Rim/', search: '', hash: '' },
      history: { replaceState() {} },
      sessionStorage: { setItem(k, v) { storageValues.set(k, v); }, getItem(k) { return storageValues.get(k) || null; }, removeItem(k) { storageValues.delete(k); } },
      atob: globalThis.atob
    };
    const bridge = installRimMcpOAuthBridge({
      client: { auth: {} },
      windowRef,
      documentRef: { title: 'RIM' },
      logger: { warn() {} }
    });
    assert.equal(bridge.active, false);
    assert.equal(storageValues.has('rim.mcp.oauth.request.v1'), false);
  }
});

test('RIM Auth bridge rejects a mismatched MCP resource and oversized OAuth state', () => {
  for (const bad of [
    { ...requestPayload(), resource: 'https://example.com/mcp' },
    { ...requestPayload(), state: 'x'.repeat(513) },
  ]) {
    const encoded = Buffer.from(JSON.stringify(bad), 'utf8').toString('base64url');
    const storageValues = new Map();
    const windowRef = {
      location: { href: 'https://dikijkot965-cpu.github.io/Rim/?rim_mcp_oauth=' + encoded, pathname: '/Rim/', search: '', hash: '' },
      history: { replaceState() {} },
      sessionStorage: {
        setItem(key, value) { storageValues.set(key, value); },
        getItem(key) { return storageValues.get(key) || null; },
        removeItem(key) { storageValues.delete(key); }
      },
      atob: globalThis.atob
    };
    const bridge = installRimMcpOAuthBridge({
      client: { auth: {} },
      windowRef,
      documentRef: { title: 'RIM' },
      logger: { warn() {} }
    });
    assert.equal(bridge.active, false);
    assert.equal(storageValues.has('rim.mcp.oauth.request.v1'), false);
  }
});

test('blocked sessionStorage does not crash RIM Auth or discard a valid in-memory request', () => {
  const encoded = Buffer.from(JSON.stringify(requestPayload()), 'utf8').toString('base64url');
  const windowRef = {
    location: { href: 'https://dikijkot965-cpu.github.io/Rim/?rim_mcp_oauth=' + encoded, pathname: '/Rim/', search: '', hash: '' },
    history: { replaceState() {} },
    atob: globalThis.atob,
    get sessionStorage() { throw new Error('SecurityError: storage is blocked'); }
  };
  const bridge = installRimMcpOAuthBridge({
    client: { auth: {} },
    windowRef,
    documentRef: { title: 'RIM' },
    logger: { warn() {} }
  });
  assert.equal(bridge.active, true);
});


test('blocked sessionStorage cleanup cannot abort startup when both storage methods throw', () => {
  const windowRef = {
    location: { href: 'https://dikijkot965-cpu.github.io/Rim/', pathname: '/Rim/', search: '', hash: '' },
    get sessionStorage() {
      return {
        getItem() { throw new Error('SecurityError: read blocked'); },
        removeItem() { throw new Error('SecurityError: remove blocked'); }
      };
    }
  };
  const bridge = installRimMcpOAuthBridge({
    client: { auth: {} },
    windowRef,
    documentRef: { title: 'RIM' },
    logger: { warn() {} }
  });
  assert.equal(bridge.active, false);
});

test('MCP OAuth bridge refuses redirects with a different origin/state or malformed authorization response', async () => {
  for (const redirectUrl of [
    'https://attacker.example/steal?code=one-time&state=test-state',
    'https://grok.com/connectors-oauth-exchange-code/?code=one-time&state=wrong-state',
    'https://grok.com/connectors-oauth-exchange-code/?state=test-state',
    'https://grok.com/connectors-oauth-exchange-code/?code=one-time&state=test-state&state=duplicate',
    'https://grok.com/connectors-oauth-exchange-code/?code=one-time&error=access_denied&state=test-state',
    'https://grok.com/connectors-oauth-exchange-code/?code=&error=access_denied&state=test-state'
  ]) {
    const payload = requestPayload();
    const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
    const nodes = [];
    const assigned = [];
    const documentRef = {
      title: 'RIM',
      body: { append(node) { this.node = node; } },
      createElement(tag) { const node = fakeNode(tag); nodes.push(node); return node; }
    };
    const session = { access_token: 'rim-session-access-token', user: { id: 'user-1' } };
    const windowRef = {
      location: {
        href: 'https://dikijkot965-cpu.github.io/Rim/?rim_mcp_oauth=' + encoded,
        pathname: '/Rim/', search: '', hash: '',
        assign(url) { assigned.push(url); }
      },
      history: { replaceState() {} },
      sessionStorage: { setItem() {}, getItem() { return null; }, removeItem() {} },
      atob: globalThis.atob,
      fetch: async () => new Response(JSON.stringify({ redirectUrl }), {
        status: 200, headers: { 'content-type': 'application/json' }
      })
    };
    const bridge = installRimMcpOAuthBridge({
      client: { auth: { async getSession() { return { data: { session } }; } } },
      windowRef,
      documentRef,
      logger: { warn() {} }
    });
    assert.equal(bridge.active, true);
    await bridge.onAuthenticated(session);
    const approve = nodes.find(node => node.tagName === 'button' && node.textContent === 'Разрешить');
    assert.ok(approve);
    approve.listeners.click();
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(assigned, [], 'untrusted authorization redirect must never be followed');
    assert.equal(approve.disabled, false, 'consent remains retryable after a rejected redirect');
    bridge.destroy();
  }
});
