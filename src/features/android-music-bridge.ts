interface AndroidMusicBridgeTransport {
  postMessage(message: string): void;
  addEventListener(type: 'message', listener: (event: MessageEvent | { data?: unknown }) => void): void;
}
interface PendingBridgeCall {
  resolve(value: unknown): void;
  reject(error: Error): void;
  timer: ReturnType<typeof setTimeout>;
}
export interface AndroidMusicSaveInput {
  fileName: string;
  mimeType: string;
  base64: string;
}
export interface AndroidMusicBridgeClient {
  hasAudioPermission(): Promise<boolean>;
  requestAudioPermission(): Promise<unknown>;
  listAudio?(): Promise<unknown>;
  saveAudio(input: AndroidMusicSaveInput): Promise<unknown>;
}
interface CapacitorMusicPlugin {
  listAudio(): Promise<unknown>;
  hasAudioPermission?(): Promise<unknown>;
  requestAudioPermission?(): Promise<unknown>;
  saveAudio?(input: AndroidMusicSaveInput): Promise<unknown>;
}
declare global {
  var RIMNativeMusic: AndroidMusicBridgeTransport | undefined;
  var Capacitor: { Plugins?: { RimMusic?: CapacitorMusicPlugin } } | undefined;
}
const pendingByBridge = new WeakMap<AndroidMusicBridgeTransport, AndroidMusicBridgeClient>();

export function createAndroidMusicBridge(bridge: AndroidMusicBridgeTransport | null | undefined): AndroidMusicBridgeClient | null {
  if (!bridge || typeof bridge.postMessage !== 'function' || typeof bridge.addEventListener !== 'function') return null;
  const existing = pendingByBridge.get(bridge);
  if (existing) return existing;
  let sequence = 0;
  const pending = new Map<string, PendingBridgeCall>();
  bridge.addEventListener('message', event => {
    let message: Record<string, unknown>;
    try {
      const raw = event?.data;
      const parsed: unknown = typeof raw === 'string' ? JSON.parse(raw) : raw;
      if (!parsed || typeof parsed !== 'object') return;
      message = parsed as Record<string, unknown>;
    } catch { return; }
    const key = String(message.id ?? '');
    const entry = pending.get(key);
    if (!entry) return;
    pending.delete(key);
    clearTimeout(entry.timer);
    if (message.ok === false || message.error) {
      entry.reject(new Error(String(message.error || 'Android music bridge request failed.')));
    } else {
      entry.resolve(message.result);
    }
  });
  const call = (
    method: string,
    timeoutMs = method === 'listAudio' || method === 'saveAudio' ? 60000 : 15000,
    payload: Record<string, unknown> = {}
  ): Promise<unknown> => new Promise((resolve, reject) => {
    const id = 'rim-music-' + (++sequence);
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error('Android не ответил на запрос музыкальной библиотеки.'));
    }, timeoutMs);
    pending.set(id, { resolve, reject, timer });
    try { bridge.postMessage(JSON.stringify({ ...payload, id, method })); }
    catch (error) {
      clearTimeout(timer);
      pending.delete(id);
      reject(error instanceof Error ? error : new Error(String(error)));
    }
  });
  const client: AndroidMusicBridgeClient = Object.freeze({
    hasAudioPermission: async () => {
      const result = await call('hasAudioPermission');
      return typeof result === 'object' && result !== null
        ? Boolean((result as { granted?: unknown }).granted)
        : Boolean(result);
    },
    requestAudioPermission: () => call('requestAudioPermission'),
    listAudio: () => call('listAudio'),
    saveAudio: ({ fileName, mimeType, base64 }: AndroidMusicSaveInput) => call('saveAudio', 60000, { fileName, mimeType, base64 })
  });
  pendingByBridge.set(bridge, client);
  return client;
}

export function getAndroidMusicBridge(): AndroidMusicBridgeClient | CapacitorMusicPlugin | null {
  const native = globalThis.RIMNativeMusic;
  if (native?.postMessage && native?.addEventListener) return createAndroidMusicBridge(native);
  const capacitor = globalThis.Capacitor?.Plugins?.RimMusic;
  if (capacitor && typeof capacitor.listAudio === 'function') return capacitor;
  return null;
}
