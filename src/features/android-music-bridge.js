const pendingByBridge = new WeakMap();

export function createAndroidMusicBridge(bridge) {
  if (!bridge || typeof bridge.postMessage !== 'function' || typeof bridge.addEventListener !== 'function') return null;
  const existing = pendingByBridge.get(bridge);
  if (existing) return existing;
  let sequence = 0;
  const pending = new Map();
  bridge.addEventListener('message', event => {
    let message;
    try { message = typeof event?.data === 'string' ? JSON.parse(event.data) : event?.data; } catch { return; }
    const key = String(message?.id ?? '');
    const entry = pending.get(key);
    if (!entry) return;
    pending.delete(key);
    clearTimeout(entry.timer);
    if (message.ok === false || message.error) entry.reject(new Error(String(message.error || 'Android music bridge request failed.')));
    else entry.resolve(message.result);
  });
  const call = (method, timeoutMs = method === 'listAudio' || method === 'saveAudio' ? 60000 : 15000, payload = {}) => new Promise((resolve, reject) => {
    const id = 'rim-music-' + (++sequence);
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error('Android не ответил на запрос музыкальной библиотеки.'));
    }, timeoutMs);
    pending.set(id, { resolve, reject, timer });
    try { bridge.postMessage(JSON.stringify({ ...payload, id, method })); }
    catch (error) { clearTimeout(timer); pending.delete(id); reject(error); }
  });
  const client = Object.freeze({
    hasAudioPermission: async () => {
      const result = await call('hasAudioPermission');
      return typeof result === 'object' && result !== null ? !!result.granted : !!result;
    },
    requestAudioPermission: () => call('requestAudioPermission'),
    listAudio: () => call('listAudio'),
    saveAudio: ({ fileName, mimeType, base64 }) => call('saveAudio', 60000, { fileName, mimeType, base64 })
  });
  pendingByBridge.set(bridge, client);
  return client;
}

export function getAndroidMusicBridge() {
  const native = globalThis.RIMNativeMusic;
  if (native?.postMessage && native?.addEventListener) return createAndroidMusicBridge(native);
  const capacitor = globalThis.Capacitor?.Plugins?.RimMusic;
  if (capacitor && typeof capacitor.listAudio === 'function') return capacitor;
  return null;
}
