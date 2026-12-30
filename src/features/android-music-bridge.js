const pendingByBridge = /* @__PURE__ */ new WeakMap();
function createAndroidMusicBridge(bridge) {
  if (!bridge || typeof bridge.postMessage !== "function" || typeof bridge.addEventListener !== "function") return null;
  const existing = pendingByBridge.get(bridge);
  if (existing) return existing;
  let sequence = 0;
  const pending = /* @__PURE__ */ new Map();
  bridge.addEventListener("message", (event) => {
    let message;
    try {
      const raw = event?.data;
      const parsed = typeof raw === "string" ? JSON.parse(raw) : raw;
      if (!parsed || typeof parsed !== "object") return;
      message = parsed;
    } catch {
      return;
    }
    const key = String(message.id ?? "");
    const entry = pending.get(key);
    if (!entry) return;
    pending.delete(key);
    clearTimeout(entry.timer);
    if (message.ok === false || message.error) {
      entry.reject(new Error(String(message.error || "Android music bridge request failed.")));
    } else {
      entry.resolve(message.result);
    }
  });
  const call = (method, timeoutMs = method === "listAudio" || method === "saveAudio" ? 6e4 : 15e3, payload = {}) => new Promise((resolve, reject) => {
    const id = "rim-music-" + ++sequence;
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error("Android \u043D\u0435 \u043E\u0442\u0432\u0435\u0442\u0438\u043B \u043D\u0430 \u0437\u0430\u043F\u0440\u043E\u0441 \u043C\u0443\u0437\u044B\u043A\u0430\u043B\u044C\u043D\u043E\u0439 \u0431\u0438\u0431\u043B\u0438\u043E\u0442\u0435\u043A\u0438."));
    }, timeoutMs);
    pending.set(id, { resolve, reject, timer });
    try {
      bridge.postMessage(JSON.stringify({ ...payload, id, method }));
    } catch (error) {
      clearTimeout(timer);
      pending.delete(id);
      reject(error instanceof Error ? error : new Error(String(error)));
    }
  });
  const client = Object.freeze({
    hasAudioPermission: async () => {
      const result = await call("hasAudioPermission");
      return typeof result === "object" && result !== null ? Boolean(result.granted) : Boolean(result);
    },
    requestAudioPermission: () => call("requestAudioPermission"),
    listAudio: () => call("listAudio"),
    saveAudio: ({ fileName, mimeType, base64 }) => call("saveAudio", 6e4, { fileName, mimeType, base64 })
  });
  pendingByBridge.set(bridge, client);
  return client;
}
function getAndroidMusicBridge() {
  const native = globalThis.RIMNativeMusic;
  if (native) return createAndroidMusicBridge(native);
  const capacitor = globalThis.Capacitor?.Plugins?.RimMusic;
  if (capacitor && typeof capacitor.listAudio === "function") return capacitor;
  return null;
}
export {
  createAndroidMusicBridge,
  getAndroidMusicBridge
};
