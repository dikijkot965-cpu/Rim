import { spawnSync } from 'node:child_process';

const target = process.env.RIM_ANDROID_SMOKE_URL;
if (!target) throw new Error('RIM_ANDROID_SMOKE_URL is required.');
const appUrl = new URL(target);
if (appUrl.protocol !== 'https:' || appUrl.username || appUrl.password) {
  throw new Error('Android smoke target must be an HTTPS URL without embedded credentials.');
}

const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
function adb(args) {
  const result = spawnSync('adb', args, { encoding: 'utf8', timeout: 30000 });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error('adb ' + args.join(' ') + ' failed: ' + (result.stderr || result.stdout || 'unknown error'));
  }
  return result.stdout || '';
}

async function findChromeTarget() {
  const deadline = Date.now() + 45000;
  let lastError = null;
  while (Date.now() < deadline) {
    try {
      const response = await fetch('http://127.0.0.1:9222/json/list');
      if (response.ok) {
        const targets = await response.json();
        const page = targets.find(item => item.type === 'page' && item.webSocketDebuggerUrl);
        if (page) return page;
      }
    } catch (error) {
      lastError = error;
    }
    await delay(1000);
  }
  throw new Error('Chrome DevTools target did not become available: ' + (lastError?.message || 'timeout'));
}

function createCdpClient(webSocketUrl) {
  const socket = new WebSocket(webSocketUrl);
  const pending = new Map();
  const exceptions = [];
  let nextId = 0;
  socket.addEventListener('message', event => {
    let message;
    try { message = JSON.parse(event.data); } catch { return; }
    if (message.id && pending.has(message.id)) {
      const handlers = pending.get(message.id);
      pending.delete(message.id);
      clearTimeout(handlers.timer);
      if (message.error) handlers.reject(new Error(message.error.message || 'CDP command failed'));
      else handlers.resolve(message.result || {});
      return;
    }
    if (message.method === 'Runtime.exceptionThrown') {
      exceptions.push(message.params?.exceptionDetails?.text || 'Uncaught browser exception');
    }
  });
  const ready = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Chrome DevTools websocket open timed out')), 15000);
    socket.addEventListener('open', () => { clearTimeout(timer); resolve(); }, { once: true });
    socket.addEventListener('error', () => { clearTimeout(timer); reject(new Error('Chrome DevTools websocket failed')); }, { once: true });
  });
  return {
    socket,
    exceptions,
    async ready() { await ready; },
    send(method, params = {}) {
      const id = ++nextId;
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          pending.delete(id);
          reject(new Error('CDP command timed out: ' + method));
        }, 15000);
        pending.set(id, { resolve, reject, timer });
        socket.send(JSON.stringify({ id, method, params }));
      });
    }
  };
}

let cdp;
try {
  adb(['shell', 'am', 'start', '-a', 'android.intent.action.VIEW', '-d', appUrl.toString()]);
  adb(['forward', 'tcp:9222', 'localabstract:chrome_devtools_remote']);
  const page = await findChromeTarget();
  cdp = createCdpClient(page.webSocketDebuggerUrl);
  await cdp.ready();
  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');
  await cdp.send('Page.navigate', { url: appUrl.toString() });
  const renderDeadline = Date.now() + 30000;
  let evaluation;
  let diagnostics;
  while (Date.now() < renderDeadline) {
    evaluation = await cdp.send('Runtime.evaluate', {
    expression: "({ href: location.href, userAgent: navigator.userAgent, viewport: { width: innerWidth, height: innerHeight, dpr: devicePixelRatio }, readyState: document.readyState, hasAuthOrApp: !!(document.getElementById('authScreen') || document.getElementById('app')), hasViewportMeta: !!document.querySelector('meta[name=viewport]'), horizontalOverflow: document.documentElement.scrollWidth > innerWidth + 2, serviceWorker: 'serviceWorker' in navigator, indexedDB: 'indexedDB' in window, webCrypto: !!(crypto && crypto.subtle), version: document.body?.dataset?.rimVersion || null })",
      returnByValue: true,
      awaitPromise: true
    });
    diagnostics = evaluation.result?.value;
    if (diagnostics?.readyState === 'complete' && diagnostics.hasAuthOrApp) break;
    await delay(500);
  }
  if (!diagnostics) throw new Error('Chrome returned no DOM diagnostics.');
  if (diagnostics.readyState !== 'complete' || !diagnostics.hasAuthOrApp) {
    throw new Error('RIM did not finish rendering its auth/app root within 30 seconds.');
  }
  console.log(JSON.stringify({ androidEmulatorSmoke: diagnostics, uncaughtExceptions: cdp.exceptions }, null, 2));

  if (!/Android/i.test(diagnostics.userAgent)) throw new Error('The active browser is not Android Chrome.');
  if (!diagnostics.hasAuthOrApp) throw new Error('RIM auth/app root did not render on Android.');
  if (!diagnostics.hasViewportMeta) throw new Error('Responsive viewport metadata is missing.');
  if (diagnostics.horizontalOverflow) throw new Error('RIM has horizontal document overflow at the emulator viewport.');
  if (!diagnostics.serviceWorker || !diagnostics.indexedDB || !diagnostics.webCrypto) {
    throw new Error('A required browser platform capability is unavailable.');
  }
  if (cdp.exceptions.length) throw new Error('Uncaught browser exceptions were observed.');
} finally {
  try { cdp?.socket?.close(); } catch { /* ignore */ }
  try { adb(['forward', '--remove', 'tcp:9222']); } catch { /* ignore */ }
}
