import { summarizeMusic, formatListeningTime, formatBytes } from '../domain/music-statistics.js';
import { RadioPlayer } from './radio-player.js';
import { AudiusCatalog } from './audius-catalog.js';
import { MusicProviderRegistry } from './music-provider-registry.js';
import { MusicMediaConverter } from './music-media-converter.js';
import { getAndroidMusicBridge } from './android-music-bridge.js';
const DB_NAME = 'rim-local-media';
const DB_VERSION = 3;
const STORE = 'tracks';
const SOURCES = 'sources';
const openDb = () => new Promise((resolve, reject) => {
  const request = indexedDB.open(DB_NAME, DB_VERSION);
  request.onupgradeneeded = () => {
    const db = request.result;
    if (!db.objectStoreNames.contains(STORE)) {
      const store = db.createObjectStore(STORE, { keyPath: 'id' });
      store.createIndex('title', 'title');
      store.createIndex('artist', 'artist');
    }
    if (!db.objectStoreNames.contains(SOURCES)) db.createObjectStore(SOURCES, { keyPath: 'id' });
  };
  request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error);
});
const transaction = async (mode, action) => { const db = await openDb(); return new Promise((resolve, reject) => { const tx = db.transaction(STORE, mode); const store = tx.objectStore(STORE); let result; try { result = action(store); } catch (error) { reject(error); return; } tx.oncomplete = () => { db.close(); resolve(result?.result ?? result); }; tx.onerror = () => { db.close(); reject(tx.error); }; tx.onabort = () => { db.close(); reject(tx.error); }; }); };
const sourceTransaction = async (mode, action) => {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(SOURCES, mode);
    let result;
    try { result = action(tx.objectStore(SOURCES)); }
    catch (error) { db.close(); reject(error); return; }
    tx.oncomplete = () => { db.close(); resolve(result?.result ?? result); };
    tx.onerror = () => { db.close(); reject(tx.error); };
    tx.onabort = () => { db.close(); reject(tx.error); };
  });
};
const requestValue = request => new Promise((resolve, reject) => { request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error); });
const isAudioFile = file => !!file && (String(file.type || '').startsWith('audio/') || /\.(mp3|m4a|aac|ogg|oga|opus|wav|flac|aiff|aif|alac|wma|webm)$/i.test(String(file.name || '')));
const parseName = file => { const base = file.name.replace(/\.[^.]+$/, ''); const parts = base.split(/\s[-–—]\s/); return parts.length > 1 ? { artist: parts.shift().trim(), title: parts.join(' - ').trim() } : { artist: 'Неизвестный исполнитель', title: base }; };
const musicDateKey = (date = new Date()) => [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-');

// Catalog playback and download flows are wired to IndexedDB, account sync and native MediaStore.
// Provider downloads are streamed under the storage cap before being persisted.
let youtubeIframeApiPromise = null;
function loadYouTubeIframeApi() {
  if (globalThis.YT?.Player) return Promise.resolve(globalThis.YT);
  if (youtubeIframeApiPromise) return youtubeIframeApiPromise;
  youtubeIframeApiPromise = new Promise((resolve, reject) => {
    const doc = globalThis.document;
    if (!doc?.createElement) { reject(new Error('Встроенный проигрыватель YouTube недоступен.')); return; }
    const previousReady = globalThis.onYouTubeIframeAPIReady;
    const timeout = setTimeout(() => { youtubeIframeApiPromise = null; reject(new Error('YouTube Player API не ответил.')); }, 18000);
    globalThis.onYouTubeIframeAPIReady = () => {
      try { previousReady?.(); } catch { /* isolate external callback */ }
      clearTimeout(timeout);
      if (globalThis.YT?.Player) resolve(globalThis.YT);
      else { youtubeIframeApiPromise = null; reject(new Error('YouTube Player API не инициализировался.')); }
    };
    let script = doc.querySelector('script[data-rim-youtube-iframe-api]');
    if (!script) {
      script = doc.createElement('script'); script.src = 'https://www.youtube.com/iframe_api'; script.async = true;
      script.dataset.rimYoutubeIframeApi = 'true';
      script.onerror = () => { clearTimeout(timeout); youtubeIframeApiPromise = null; reject(new Error('Не удалось загрузить YouTube Player API.')); };
      (doc.head || doc.body).append(script);
    }
  });
  return youtubeIframeApiPromise;
}

export class LocalMusicLibrary {
  constructor({ root, logger, client = null, getUser = () => null }) { this.root = root; this.logger = logger; this.client = client; this.getUser = getUser; this.objectUrls = new Map(); this.query = ''; this.filter = 'all'; this.expanded = new Set(); this.audio = null; this.activeTrack = null; this.activeTrackRecord = null; this.sessionSeconds = 0; this.lastTickAt = 0; this.lastPersistAt = 0; this.completedForSession = false; this.persistPromise = Promise.resolve(); this.playlists = this.readPlaylists(); this.playbackQueue = []; this.currentQueueIndex = -1; this.repeatMode = 'off'; this.radioPlayer = new RadioPlayer({ logger }); this.catalog = new AudiusCatalog({ logger }); this.providers = new MusicProviderRegistry({ audius: this.catalog, logger }); this.mediaConverter = new MusicMediaConverter({ logger }); this.catalogTracks = new Map(); this.catalogMetadata = new Map(); this.catalogStatus = ''; this.catalogLoading = false; this.catalogQuery = ''; this.catalogSearchSequence = 0; this.catalogAbortController = null; this.catalogOffset = 0; this.catalogPageSize = 50; this.catalogHasMore = false; this.catalogLoadingMore = false; this.activeCatalogTrack = null; this.activeSection = 'player'; this.youtubePlayer = null; this.youtubeStatsTimer = null; this.youtubeSessionStarted = false; this.catalogSavedIds = new Set(); }
  async all() { const db = await openDb(); try { return await requestValue(db.transaction(STORE).objectStore(STORE).getAll()); } finally { db.close(); } }
  playlistStorageKey() { return 'rim.music.playlists.v1:' + (this.getUser?.()?.id || 'local'); }
  readPlaylists() { try { const rows = JSON.parse(globalThis.localStorage?.getItem(this.playlistStorageKey()) || '[]'); return Array.isArray(rows) ? rows.filter(x => x && typeof x.id === 'string' && typeof x.name === 'string' && Array.isArray(x.trackIds)) : []; } catch { return []; } }
  savePlaylists() { try { globalThis.localStorage?.setItem(this.playlistStorageKey(), JSON.stringify(this.playlists)); return true; } catch (error) { this.logger?.warn?.('music.playlists.persist.failed', { message: error?.message || String(error) }); return false; } }
  async createPlaylist(visibleTracks = []) {
    const raw = globalThis.prompt?.('Название плейлиста:'); if (raw == null) return null;
    const name = String(raw).trim().slice(0, 60); if (!name) throw new Error('Название плейлиста не может быть пустым.');
    const trackIds = [...new Set((visibleTracks || []).map(x => String(x.id)).filter(Boolean))]; if (!trackIds.length) throw new Error('В текущем списке нет треков для плейлиста.');
    const playlist = { id: crypto.randomUUID(), name, trackIds, createdAt: new Date().toISOString() };
    this.playlists.unshift(playlist); if (!this.savePlaylists()) { this.playlists.shift(); throw new Error('Не удалось сохранить плейлист.'); }
    const select = this.root?.querySelector?.('[data-playlist-select]');
    const option = globalThis.document?.createElement?.('option');
    if (select && option) { option.value = playlist.id; option.textContent = playlist.name; select.prepend(option); select.value = playlist.id; }
    return playlist;
  }
  async playPlaylist(playlistId, audio = this.audio || this.root?.querySelector?.('[data-player]')) {
    const playlist = this.playlists.find(x => String(x.id) === String(playlistId)); if (!playlist) throw new Error('Плейлист не найден.');
    if (!audio) throw new Error('Аудиоплеер ещё не создан.');
    const tracks = await this.allMerged(); const available = new Set(tracks.map(x => String(x.id)));
    this.playbackQueue = playlist.trackIds.map(String).filter(id => available.has(id));
    if (!this.playbackQueue.length) throw new Error('В плейлисте нет доступных файлов.');
    this.currentQueueIndex = 0; await this.play(this.playbackQueue[0], audio, { preserveQueue: true });
    const track = tracks.find(x => String(x.id) === this.playbackQueue[0]);
    const title = this.root?.querySelector?.('[data-player-title]'); if (title && track) title.textContent = track.artist + ' — ' + track.title;
    const wrap = this.root?.querySelector?.('[data-player-wrap]'); if (wrap) wrap.hidden = false; return true;
  }
  async nextTrack({ ended = false } = {}) {
    const audio = this.audio || this.root?.querySelector?.('[data-player]'); if (!audio || !this.playbackQueue.length) return false;
    if (!ended && this.activeTrack) await this.finishSession(false);
    let index = this.currentQueueIndex + 1; if (index >= this.playbackQueue.length) { if (this.repeatMode === 'all') index = 0; else return false; }
    const id = this.playbackQueue[index]; this.currentQueueIndex = index; await this.play(id, audio, { preserveQueue: true });
    const track = (await this.allMerged()).find(x => String(x.id) === String(id)); const title = this.root?.querySelector?.('[data-player-title]');
    if (title && track) title.textContent = track.artist + ' — ' + track.title; return true;
  }
  toggleRepeat() { this.repeatMode = this.repeatMode === 'off' ? 'all' : this.repeatMode === 'all' ? 'one' : 'off'; return this.repeatMode; }
  async previousTrack() {
    const audio = this.audio || this.root?.querySelector?.('[data-player]'); if (!audio || !this.playbackQueue.length) return false;
    if (Number(audio.currentTime) > 3) { audio.currentTime = 0; return true; }
    if (this.activeTrack) await this.finishSession(false);
    let index = this.currentQueueIndex - 1; if (index < 0) { if (this.repeatMode === 'all') index = this.playbackQueue.length - 1; else { audio.currentTime = 0; return false; } }
    const id = this.playbackQueue[index]; this.currentQueueIndex = index; await this.play(id, audio, { preserveQueue: true });
    const track = (await this.allMerged()).find(x => String(x.id) === String(id)); const title = this.root?.querySelector?.('[data-player-title]');
    if (title && track) title.textContent = track.artist + ' — ' + track.title; return true;
  }
  bindMediaSession(track, audio) {
    const session = globalThis.navigator?.mediaSession; if (!session) return;
    try { if (typeof globalThis.MediaMetadata === 'function') session.metadata = new globalThis.MediaMetadata({ title: track.title || 'Трек', artist: track.artist || 'Неизвестный исполнитель', album: 'Музыка РИМа' }); } catch { /* browser support varies */ }
    const actions = { play: () => audio.play(), pause: () => audio.pause(), nexttrack: () => this.nextTrack(), previoustrack: () => this.previousTrack() };
    for (const [name, handler] of Object.entries(actions)) { try { session.setActionHandler(name, () => { Promise.resolve(handler()).catch(error => this.logger?.warn?.('music.media_session.action.failed', { action: name, message: error?.message || String(error) })); }); } catch { /* unsupported action */ } }
  }
  async addFiles(files) {
    const audioFiles = [...files].filter(file => file.type.startsWith('audio/') || /\.(mp3|m4a|aac|ogg|opus|wav|flac|webm)$/i.test(file.name));
    if (!audioFiles.length) throw new Error('Не выбраны аудиофайлы поддерживаемого формата.');
    const records = audioFiles.map(file => { const parsed = parseName(file); return { id: crypto.randomUUID(), title: parsed.title, artist: parsed.artist, fileName: file.name, mimeType: file.type || 'application/octet-stream', size: file.size, blob: file, addedAt: new Date().toISOString(), plays: 0, completedPlays: 0, listenedSeconds: 0, dailyPlays: {}, favorite: false, lastPlayedAt: null }; });
    this.setUploadStatus(`Сохраняем ${records.length} файл(ов) в локальную библиотеку…`, true);
    await this.requestPersistentStorage();
    await transaction('readwrite', store => { for (const record of records) store.put(record); });
    await this.render();
    this.setUploadStatus(`Сохранено на устройстве: ${records.length}. Синхронизируем облачную копию…`, true, 0);
    let cloud = { uploaded: 0, failed: 0, skipped: records.length };
    try { cloud = await this.uploadToCloud(records); }
    catch (error) { this.logger?.warn?.('music.cloud.upload.failed', { message: error?.message || String(error) }); }
    await this.render();
    const cloudMessage = cloud.skipped === records.length
      ? 'Облачная копия не создавалась (войдите в аккаунт для синхронизации).'
      : `Облако: ${cloud.uploaded} загружено, ${cloud.failed} ошибок.`;
    const persistenceMessage = this.persistenceGranted
      ? 'Браузер предоставил постоянное хранилище.'
      : 'Локальные данные могут быть удалены при очистке данных сайта или нехватке места.';
    this.setUploadStatus(`Готово. Локально сохранено: ${records.length}. ${cloudMessage} ${persistenceMessage}`, false);
    return audioFiles.length;
  }


  async scanDirectorySource(source, handle = source?.handle, { render = true } = {}) {
    if (!handle || typeof handle.entries !== 'function') throw new Error('Браузер не предоставляет доступ к содержимому выбранной папки.');
    const existing = (await this.all()).filter(track => track.sourceId === source.id && track.sourcePath);
    const existingByPath = new Map(existing.map(track => [track.sourcePath, track]));
    const records = [];
    let visited = 0;
    const maxEntries = 15000;
    const walk = async (directory, prefix = '', depth = 0) => {
      if (depth > 16) throw new Error('Слишком большая глубина вложенности музыкальной папки.');
      for await (const [name, entry] of directory.entries()) {
        if (name.startsWith('.')) continue;
        visited += 1;
        if (visited > maxEntries) throw new Error('В папке слишком много элементов. Разделите библиотеку на несколько папок.');
        const relativePath = prefix ? prefix + '/' + name : name;
        if (entry.kind === 'directory') { await walk(entry, relativePath, depth + 1); continue; }
        if (entry.kind !== 'file' || !isAudioFile({ name, type: '' })) continue;
        try {
          const file = await entry.getFile();
          const previous = existingByPath.get(relativePath);
          const parsed = parseName(file);
          records.push({
            ...(previous || {}),
            id: previous?.id || crypto.randomUUID(),
            title: previous?.title || parsed.title,
            artist: previous?.artist || parsed.artist,
            fileName: file.name,
            mimeType: file.type || 'application/octet-stream',
            size: file.size,
            blob: null,
            fileHandle: entry,
            sourceType: 'file-system-access',
            sourceId: source.id,
            sourcePath: relativePath,
            sourceName: source.name,
            addedAt: previous?.addedAt || new Date().toISOString(),
            plays: previous?.plays || 0,
            completedPlays: previous?.completedPlays || 0,
            listenedSeconds: previous?.listenedSeconds || 0,
            dailyPlays: previous?.dailyPlays || {},
            favorite: !!previous?.favorite,
            lastPlayedAt: previous?.lastPlayedAt || null
          });
        } catch (error) {
          this.logger?.warn?.('music.directory.file_unavailable', { path: relativePath, message: error?.message || String(error) });
        }
      }
    };
    await walk(handle);
    if (records.length) await transaction('readwrite', store => { for (const record of records) store.put(record); });
    await sourceTransaction('readwrite', store => store.put({ ...source, lastScannedAt: new Date().toISOString() }));
    if (render) await this.render();
    return records.length;
  }

  async addDirectoryHandle(handle) {
    if (!handle || handle.kind !== 'directory') throw new Error('Выберите музыкальную папку.');
    let permission = typeof handle.queryPermission === 'function' ? await handle.queryPermission({ mode: 'read' }) : 'prompt';
    if (permission !== 'granted' && typeof handle.requestPermission === 'function') permission = await handle.requestPermission({ mode: 'read' });
    if (permission !== 'granted') throw new Error('Нет разрешения на чтение папки. Повторно подключите её и разрешите доступ.');
    const sources = await sourceTransaction('readonly', store => store.getAll());
    let source = null;
    for (const candidate of sources || []) {
      if (candidate.handle?.isSameEntry && await candidate.handle.isSameEntry(handle)) { source = candidate; break; }
    }
    if (!source) source = { id: crypto.randomUUID(), name: handle.name || 'Музыкальная папка', handle, addedAt: new Date().toISOString() };
    else source = { ...source, handle, name: handle.name || source.name };
    await sourceTransaction('readwrite', store => store.put(source));
    await this.requestPersistentStorage();
    return this.scanDirectorySource(source, handle);
  }

  async refreshLinkedDirectories() {
    const sources = await sourceTransaction('readonly', store => store.getAll());
    if (!sources?.length) throw new Error('Подключённых папок пока нет. Сначала подключите музыкальную папку.');
    let imported = 0;
    let denied = 0;
    for (const source of sources) {
      const handle = source.handle;
      if (!handle) { denied += 1; continue; }
      const permission = typeof handle.queryPermission === 'function' ? await handle.queryPermission({ mode: 'read' }) : 'prompt';
      if (permission !== 'granted') { denied += 1; continue; }
      imported += await this.scanDirectorySource(source, handle, { render: false });
    }
    await this.render();
    return { imported, denied, sources: sources.length };
  }

  async importNativeLibrary() {
    const bridge = getAndroidMusicBridge();
    if (!bridge || typeof bridge.listAudio !== 'function') throw new Error('Нативный доступ к MediaStore не подключён в этой сборке APK.');
    if (typeof bridge.hasAudioPermission === 'function' && !(await bridge.hasAudioPermission())) {
      await bridge.requestAudioPermission?.();
      throw new Error('Android запросил разрешение на аудиофайлы. После системного подтверждения нажмите «Сканировать Android» ещё раз.');
    }
    const raw = await bridge.listAudio();
    const payload = typeof raw === 'string' ? JSON.parse(raw) : raw;
    if (payload?.permissionRequired) {
      await bridge.requestAudioPermission?.();
      throw new Error('Разрешите RIM доступ к аудиофайлам Android, затем повторите сканирование.');
    }
    if (payload?.error) throw new Error('Android не смог прочитать музыкальную библиотеку.');
    const rows = Array.isArray(payload) ? payload : Array.isArray(payload?.tracks) ? payload.tracks : [];
    this.nativeLibraryTruncated = !!payload?.truncated;
    const existing = new Map((await this.all()).map(track => [String(track.id), track]));
    const records = rows.filter(row => row && (row.uri || row.contentUri)).map(row => {
      const id = 'android-media:' + String(row.id ?? row.uri ?? row.contentUri);
      const previous = existing.get(id);
      return {
        ...(previous || {}),
        id,
        title: String(row.title || previous?.title || 'Без названия'),
        artist: String(row.artist || previous?.artist || 'Неизвестный исполнитель'),
        album: String(row.album || previous?.album || ''),
        fileName: String(row.displayName || row.name || previous?.fileName || row.title || 'Аудиофайл'),
        mimeType: String(row.mimeType || previous?.mimeType || 'audio/*'),
        size: Number(row.size ?? previous?.size) || 0,
        durationMs: Number(row.duration ?? row.durationMs ?? previous?.durationMs) || 0,
        sourceUri: String(row.uri || row.contentUri),
        sourceType: 'android-media-store',
        blob: null,
        addedAt: previous?.addedAt || (row.dateAdded ? new Date(Number(row.dateAdded) * 1000).toISOString() : new Date().toISOString()),
        plays: previous?.plays || 0,
        completedPlays: previous?.completedPlays || 0,
        listenedSeconds: previous?.listenedSeconds || 0,
        dailyPlays: previous?.dailyPlays || {},
        favorite: !!previous?.favorite,
        lastPlayedAt: previous?.lastPlayedAt || null
      };
    });
    if (records.length) await transaction('readwrite', store => { for (const record of records) store.put(record); });
    await this.render();
    return records.length;
  }

  setUploadStatus(message, busy = false, progress = null) {
    const status = this.root?.querySelector?.('[data-music-status]');
    if (!status) return;
    status.hidden = !message;
    const label = status.querySelector?.('[data-status-text]');
    if (label) label.textContent = String(message || '');
    else status.textContent = String(message || '');
    const bar = status.querySelector?.('[data-status-progress]');
    if (bar) { bar.hidden = !busy || progress == null; if (progress != null) bar.value = Math.max(0, Math.min(100, Number(progress) || 0)); }
    status.setAttribute('aria-busy', busy ? 'true' : 'false');
  }

  async requestPersistentStorage() {
    if (this.persistenceRequested) return this.persistenceGranted;
    this.persistenceRequested = true;
    try {
      const storage = globalThis.navigator?.storage;
      if (typeof storage?.persist === 'function') {
        this.persistenceGranted = await storage.persist();
      } else {
        this.persistenceGranted = false;
      }
    } catch (error) {
      this.persistenceGranted = false;
      this.logger?.warn?.('music.storage.persistence_unavailable', { message: error?.message || String(error) });
    }
    return this.persistenceGranted;
  }
  async update(id, patch) {
    let localRecord = null;
    await transaction('readwrite', store => {
      const req = store.get(id);
      req.onsuccess = () => { if (req.result) { localRecord = { ...req.result, ...patch }; store.put(localRecord); } };
    });
    if (!localRecord && this.activeTrackRecord && String(this.activeTrackRecord.id) === String(id) && this.activeTrackRecord.sourceType === 'catalog-link') {
      localRecord = { ...this.activeTrackRecord, ...patch };
    }
    const user = this.getUser?.();
    if (localRecord?.sourceType === 'catalog-link' && user?.id && this.client?.from) {
      const row = { user_id: user.id, provider: localRecord.provider, provider_track_id: localRecord.providerId, title: localRecord.title, artist: localRecord.artist, artwork_url: localRecord.artworkUrl || '', permalink: localRecord.permalink || (localRecord.provider === 'youtube-music' ? 'https://music.youtube.com/watch?v=' + localRecord.providerId : 'https://audius.co'), duration_seconds: Number(localRecord.duration) || 0, play_count: localRecord.plays || 0, completed_plays: localRecord.completedPlays || 0, listened_seconds: localRecord.listenedSeconds || 0, daily_plays: localRecord.dailyPlays || {}, is_favorite: !!localRecord.favorite, last_played_at: localRecord.lastPlayedAt || null };
      const { error } = await this.client.from('music_catalog_saves').upsert(row, { onConflict: 'user_id,provider,provider_track_id' });
      if (error) this.logger?.warn?.('music.catalog.stats.sync.failed', { message: error.message || String(error) });
      return localRecord;
    }
    const remoteOwnerId = this.remoteTrackOwners?.get(String(id));
    if (!['file-system-access', 'android-media-store'].includes(localRecord?.sourceType) && user?.id && this.client?.from && (!remoteOwnerId || remoteOwnerId === String(user.id))) {
      const cloudPatch = {};
      if ('plays' in patch) cloudPatch.play_count = patch.plays;
      if ('completedPlays' in patch) cloudPatch.completed_plays = patch.completedPlays;
      if ('listenedSeconds' in patch) cloudPatch.listened_seconds = patch.listenedSeconds;
      if ('dailyPlays' in patch) cloudPatch.daily_plays = patch.dailyPlays;
      if ('favorite' in patch) cloudPatch.is_favorite = patch.favorite;
      if ('lastPlayedAt' in patch) cloudPatch.last_played_at = patch.lastPlayedAt;
      if (Object.keys(cloudPatch).length) {
        const { error } = await this.client.from('music_tracks').update(cloudPatch).eq('id', id).eq('user_id', user.id);
        if (error) this.logger?.warn?.('music.cloud.stats.failed', { trackId: id, message: error.message });
      }
    }
    return localRecord;
  }
  async remove(id) {
    const record = (await this.all()).find(item => String(item.id) === String(id));
    if (record?.sourceType === 'catalog-link' && ['youtube-music', 'audius'].includes(record.provider)) {
      const user = this.getUser?.();
      if (user?.id && this.client?.from) {
        const { error } = await this.client.from('music_catalog_saves').delete().eq('user_id', user.id).eq('provider', record.provider).eq('provider_track_id', record.providerId);
        if (error) this.logger?.warn?.('music.catalog.remove.cloud.failed', { message: error.message || String(error) });
      }
    }
    await transaction('readwrite', store => store.delete(id));
    if (record?.sourceType === 'catalog-link' && record.provider && record.providerId) {
      this.catalogSavedIds.delete('catalog:' + record.provider + ':' + record.providerId);
    }
    const url = this.objectUrls.get(id); if (url) URL.revokeObjectURL(url); this.objectUrls.delete(id);
    await this.render();
  }
  persistSession(final = false) {
    const persist = async () => {
      if (!this.activeTrack || this.sessionSeconds <= 0) return;
      const now = Date.now();
      if (!final && now - this.lastPersistAt < 10000) return;
      const seconds = Math.floor(this.sessionSeconds);
      if (!seconds) return;
      const track = this.activeTrackRecord;
      if (!track) return;
      const listenedSeconds = (track.listenedSeconds || 0) + seconds;
      await this.update(track.id, { listenedSeconds });
      this.activeTrackRecord = { ...track, listenedSeconds };
      this.sessionSeconds -= seconds; this.lastPersistAt = now;
    };
    this.persistPromise = this.persistPromise.then(persist, persist);
    return this.persistPromise;
  }
  async finishSession(completed = false) {
    if (!this.activeTrack) return;
    const id = this.activeTrack;
    await this.persistSession(true);
    if (completed && !this.completedForSession) {
      this.completedForSession = true;
      const track = this.activeTrackRecord;
      if (track) {
        const completedPlays = (track.completedPlays || 0) + 1;
        await this.update(id, { completedPlays });
        this.activeTrackRecord = { ...track, completedPlays };
      }
    }
    this.activeTrack = null; this.activeTrackRecord = null; this.sessionSeconds = 0; this.completedForSession = false;
  }
  bindAudio(audio) {
    if (audio.dataset.rimStatsBound) return;
    audio.dataset.rimStatsBound = '1';
    audio.addEventListener('timeupdate', async () => {
      if (!this.activeTrack || audio.paused) return;
      const now = Date.now();
      if (this.lastTickAt) this.sessionSeconds += Math.min(2, Math.max(0, (now - this.lastTickAt) / 1000));
      this.lastTickAt = now;
      const duration = Number(audio.duration);
      if (!this.completedForSession && Number.isFinite(duration) && duration > 0 && audio.currentTime / duration >= 0.9) {
        const track = this.activeTrackRecord;
        if (track) {
          const completedPlays = (track.completedPlays || 0) + 1;
          await this.update(track.id, { completedPlays });
          this.activeTrackRecord = { ...track, completedPlays };
        }
        this.completedForSession = true;
      }
      await this.persistSession(false);
    });
    audio.addEventListener('pause', () => { this.lastTickAt = 0; this.persistSession(true).catch(error => this.logger.warn('music.stats.persist.failed', { message: error.message })); });
    audio.addEventListener('ended', async () => {
      const finishedId = this.activeTrack;
      try { if (this.activeCatalogTrack) { this.activeCatalogTrack = null; return; } await this.finishSession(true); if (this.repeatMode === 'one' && finishedId) { await this.play(finishedId, audio, { preserveQueue: true }); return; } await this.nextTrack({ ended: true }); }
      catch (error) { this.logger?.warn?.('music.queue.advance.failed', { message: error?.message || String(error) }); }
    });
  }
  dispose() { this.catalogAbortController?.abort(); this.catalogAbortController = null; this.activeCatalogTrack = null; if (this.youtubeStatsTimer) clearInterval(this.youtubeStatsTimer); this.youtubeStatsTimer = null; try { this.youtubePlayer?.destroy?.(); } catch { /* detached player */ } this.youtubePlayer = null; this.audio?.pause?.(); if (this.activeTrack) this.finishSession(false).catch(() => {}); try { const session = globalThis.navigator?.mediaSession; for (const action of ['play','pause','nexttrack','previoustrack']) session?.setActionHandler?.(action, null); if (session) session.metadata = null; } catch { /* ignore */ } this.radioPlayer?.dispose?.(); for (const url of this.objectUrls.values()) URL.revokeObjectURL(url); this.objectUrls.clear(); this.audio = null; }
  async play(id, audio, { preserveQueue = false } = {}) {
    const tracks = await this.allMerged();
    const track = tracks.find(item => String(item.id) === String(id));
    if (!track) throw new Error('Трек не найден.');
    if (track.sourceType === 'catalog-link' && track.provider === 'youtube-music') return this.playYouTubeMusicTrack({ provider: 'youtube-music', providerId: track.providerId, title: track.title, artist: track.artist, permalink: track.permalink, artworkUrl: track.artworkUrl, duration: track.duration, kind: track.kind }, { record: track });
    if (!preserveQueue) { this.playbackQueue = tracks.map(item => String(item.id)); this.currentQueueIndex = this.playbackQueue.indexOf(String(id)); }
    else this.currentQueueIndex = this.playbackQueue.indexOf(String(id));

    const previousTrack = this.activeTrackRecord;
    if (this.activeTrack && String(this.activeTrack) !== String(id)) {
      await this.finishSession(false);
      if (previousTrack?.remotePath || previousTrack?.fileHandle) {
        const previousUrl = this.objectUrls.get(String(previousTrack.id));
        if (previousUrl) URL.revokeObjectURL(previousUrl);
        this.objectUrls.delete(String(previousTrack.id));
      }
    }

    this.activeCatalogTrack = null;
    if (this.youtubeStatsTimer) clearInterval(this.youtubeStatsTimer);
    this.youtubeStatsTimer = null; this.youtubeSessionStarted = false;
    try { this.youtubePlayer?.pauseVideo?.(); this.youtubePlayer?.destroy?.(); } catch { /* optional player */ }
    this.youtubePlayer = null;
    const youtubeHost = this.root?.querySelector?.('[data-youtube-player]'); if (youtubeHost) youtubeHost.hidden = true;
    if (audio) audio.hidden = false;
    let url = null;
    if (track.sourceType === 'android-media-store' && track.sourceUri) {
      url = track.sourceUri;
    } else if (track.fileHandle) {
      const permission = typeof track.fileHandle.queryPermission === 'function' ? await track.fileHandle.queryPermission({ mode: 'read' }) : 'granted';
      if (permission !== 'granted') throw new Error('Доступ к исходному файлу отозван. Повторно подключите музыкальную папку, чтобы выдать разрешение.');
      const file = await track.fileHandle.getFile();
      const cached = this.objectUrls.get(String(id));
      if (cached) URL.revokeObjectURL(cached);
      url = URL.createObjectURL(file);
      this.objectUrls.set(String(id), url);
    } else if (track.remotePath) {
      // Private Storage download uses the current user's JWT and evaluates RLS
      // at request time. Do not mint long-lived bearer URLs for shared media.
      if (!this.client?.storage?.from) throw new Error('Облачное хранилище недоступно.');
      const { data, error } = await this.client.storage.from('music-library').download(track.remotePath);
      if (error) throw new Error(error.message || 'Нет доступа к аудиофайлу.');
      if (!data || typeof data.size !== 'number') throw new Error('Хранилище вернуло пустой аудиофайл.');
      const cached = this.objectUrls.get(String(id));
      if (cached) URL.revokeObjectURL(cached);
      url = URL.createObjectURL(data);
      this.objectUrls.set(String(id), url);
    } else {
      url = track.remoteUrl || this.objectUrls.get(String(id)) || (track.blob ? URL.createObjectURL(track.blob) : null);
      if (!url) throw new Error('Файл трека недоступен.');
      if (!track.remoteUrl && !this.objectUrls.has(String(id))) this.objectUrls.set(String(id), url);
    }
    audio.src = url;
    this.audio = audio;
    this.bindAudio(audio);
    this.activeTrack = id;
    this.activeTrackRecord = track;
    this.sessionSeconds = 0;
    this.lastTickAt = Date.now();
    this.lastPersistAt = Date.now();
    this.completedForSession = false;
    try {
      await audio.play();
      this.bindMediaSession(track, audio);
    } catch (error) {
      this.activeTrack = null;
      this.activeTrackRecord = null;
      this.lastTickAt = 0;
      throw error;
    }
    const day = musicDateKey();
    const dailyPlays = { ...(track.dailyPlays || {}), [day]: ((track.dailyPlays || {})[day] || 0) + 1 };
    const updatedTrack = { ...track, plays: (track.plays || 0) + 1, dailyPlays, lastPlayedAt: new Date().toISOString() };
    await this.update(id, { plays: updatedTrack.plays, dailyPlays, lastPlayedAt: updatedTrack.lastPlayedAt });
    this.activeTrackRecord = updatedTrack;
  }
  renderCatalogResults() {
    const rows = [...this.catalogTracks.values()].map(track => {
      const artwork = track.artworkUrl
        ? '<img loading="lazy" decoding="async" referrerpolicy="no-referrer" alt="" src="' + this.escape(track.artworkUrl) + '" style="width:52px;height:52px;object-fit:cover;border-radius:8px">'
        : '<span aria-hidden="true" style="width:52px;height:52px;display:grid;place-items:center">♫</span>';
      const duration = track.duration ? Math.floor(track.duration / 60) + ':' + String(track.duration % 60).padStart(2, '0') : '';
      const play = track.provider === 'youtube-music' || track.isStreamable
        ? '<button class="action-btn" type="button" data-catalog-play="' + this.escape(track.id) + '">▶ Слушать</button>'
        : '<span class="caption">Прослушивание недоступно</span>';
      const savedId = 'catalog:' + track.provider + ':' + (track.providerId || track.id);
      const isSaved = this.catalogSavedIds.has(savedId);
      const save = '<button class="action-btn" type="button" data-catalog-save="' + this.escape(track.id) + '"' + (isSaved ? ' disabled' : '') + '>' + (isSaved ? '✓ В библиотеке' : '＋ В библиотеку') + '</button>';
      const download = track.provider === 'youtube-music' ? save : this.providers.downloadUrl(track)
        ? '<button class="action-btn" type="button" data-catalog-download="' + this.escape(track.id) + '">↓ Скачать в RIM</button>'
        : save;
      const providerLabel = track.source === 'YouTube Music' ? 'YouTube Music' : 'Audius';
      const kindLabel = track.provider === 'youtube-music' ? (track.kind === 'video' ? 'Видео / версия' : 'Песня') : 'Аудиотрек';
      const metadata = this.catalogMetadata.get(String(track.id));
      const metadataLine = metadata
        ? '<small class="rim-music-metadata-match">MusicBrainz: ' + this.escape(metadata.artist || 'Исполнитель не указан') + (metadata.firstReleaseDate ? ' · ' + this.escape(metadata.firstReleaseDate) : '') + '</small>'
        : '';
      const metadataAction = track.provider === 'youtube-music'
        ? '<button class="action-btn" type="button" data-catalog-metadata="' + this.escape(track.id) + '">Сверить метаданные</button>'
        : '';
      const link = track.permalink
        ? '<a href="' + this.escape(track.permalink) + '" target="_blank" rel="noopener noreferrer">' + providerLabel + '</a>'
        : '<span>' + providerLabel + '</span>';
      return '<article class="rim-local-track rim-music-catalog-result"><div class="rim-local-track-top">' + artwork + '<div class="rim-local-track-title"><b>' + this.escape(track.title) + '</b><small>' + this.escape(track.artist) + (duration ? ' · ' + duration : '') + ' · ' + kindLabel + '</small></div></div><div class="rim-music-playback-actions">' + play + download + metadataAction + link + metadataLine + '</div></article>';
    }).join('');
    const empty = !rows && this.catalogStatus.includes('не активирован')
      ? '<p class="empty-state">Поиск YouTube Music пока не подключён к серверу RIM. <a href="https://music.youtube.com/search?q=' + encodeURIComponent(this.catalogQuery) + '" target="_blank" rel="noopener noreferrer">Открыть поиск в YouTube Music</a></p>'
      : (!rows && this.catalogStatus.includes('не найдено') ? '<p class="empty-state">Совпадений не найдено.</p>' : '');
    const more = this.catalogHasMore
      ? '<div class="rim-music-catalog-more"><button class="action-btn" type="button" data-catalog-more' + (this.catalogLoadingMore ? ' disabled' : '') + '>' + (this.catalogLoadingMore ? 'Загружаем…' : 'Показать ещё') + '</button></div>'
      : '';
    return rows || empty ? rows + more : more;
  }

  setActiveSection(section) {
    this.activeSection = section === 'radio' ? 'radio' : 'player';
    const player = this.root?.querySelector?.('.rim-local-music');
    const radio = this.radioPlayer?.element;
    if (player) player.style.display = this.activeSection === 'player' ? '' : 'none';
    if (radio) radio.style.display = this.activeSection === 'radio' ? '' : 'none';
    this.root?.querySelectorAll?.('[data-music-section]').forEach(button => {
      const active = button.dataset.musicSection === this.activeSection;
      button.classList.toggle('active', active);
      button.setAttribute('aria-pressed', String(active));
    });
  }

  updateCatalogPanel() {
    const status = this.root?.querySelector?.('[data-catalog-status]');
    if (status) status.textContent = this.catalogLoading ? 'Ищем в YouTube Music…' : this.catalogLoadingMore ? 'Загружаем ещё результаты YouTube Music…' : this.catalogStatus;
    const results = this.root?.querySelector?.('[data-catalog-results]');
    if (results) results.innerHTML = this.renderCatalogResults();
  }

  async searchCatalog(query) {
    const normalized = String(query || '').trim();
    if (!normalized) {
      this.catalogSearchSequence += 1;
      this.catalogAbortController?.abort();
      this.catalogAbortController = null;
      this.catalogQuery = '';
      this.catalogOffset = 0;
      this.catalogHasMore = false;
      this.catalogLoadingMore = false;
      this.catalogLoading = false;
      this.catalogStatus = 'Введите название композиции или исполнителя.';
      this.catalogTracks.clear();
      this.catalogMetadata.clear();
      this.updateCatalogPanel();
      return [];
    }
    this.catalogQuery = normalized;
    this.catalogOffset = 0;
    this.catalogHasMore = false;
    this.catalogLoadingMore = false;
    this.catalogAbortController?.abort();
    this.catalogAbortController = new AbortController();
    const signal = this.catalogAbortController.signal;
    const sequence = ++this.catalogSearchSequence;
    this.catalogLoading = true;
    this.catalogStatus = '';
    this.catalogTracks.clear();
    this.catalogMetadata.clear();
    this.updateCatalogPanel();
    try {
      const rows = await this.providers.search(normalized, { limit: this.catalogPageSize, offset: 0, signal });
      if (sequence !== this.catalogSearchSequence) return [];
      this.catalogTracks = new Map(rows.map(track => [String(track.id), track]));
      this.catalogOffset = 0;
      this.catalogHasMore = false;
      const sources = 'YouTube Music';
      const youtubeStatus = this.providers.youtubeMusic?.enabled
        ? 'YouTube Music подключён.'
        : 'YouTube Music пока не подключён: требуется развернуть Music API и задать RIM_MUSIC_CONFIG.youtubeMusicApiBase.';
      this.catalogStatus = rows.length
        ? 'Найдено: ' + rows.length + '. Источники: ' + sources + '. ' + youtubeStatus
        : (this.providers.youtubeMusic?.enabled ? 'В YouTube Music совпадений не найдено.' : 'Поиск YouTube Music ещё не активирован на сервере RIM. ' + youtubeStatus);
      return rows;
    } catch (error) {
      if (sequence !== this.catalogSearchSequence) return [];
      this.catalogStatus = error?.message || 'Не удалось выполнить поиск.';
      this.logger?.warn?.('music.catalog.search.failed', { message: this.catalogStatus });
      return [];
    } finally {
      if (sequence === this.catalogSearchSequence) {
        this.catalogLoading = false;
        this.updateCatalogPanel();
      }
    }
  }

  async loadMoreCatalog() {
    if (this.catalogLoadingMore || !this.catalogHasMore || !this.catalogQuery) return [];
    const sequence = this.catalogSearchSequence;
    const query = this.catalogQuery;
    this.catalogLoadingMore = true;
    this.updateCatalogPanel();
    try {
      const rows = await this.providers.search(query, { limit: this.catalogPageSize, offset: this.catalogOffset, signal: this.catalogAbortController?.signal });
      if (sequence !== this.catalogSearchSequence || query !== this.catalogQuery) return [];
      for (const track of rows) {
        const id = String(track.id);
        if (!this.catalogTracks.has(id)) this.catalogTracks.set(id, track);
      }
      this.catalogOffset = 0;
      this.catalogHasMore = false;
      this.catalogStatus = 'Загружено результатов YouTube Music: ' + this.catalogTracks.size + '.';
      return rows;
    } catch (error) {
      if (sequence === this.catalogSearchSequence) {
        this.catalogStatus = error?.message || 'Не удалось загрузить следующую страницу.';
        this.logger?.warn?.('music.catalog.pagination.failed', { message: this.catalogStatus });
      }
      return [];
    } finally {
      if (sequence === this.catalogSearchSequence) {
        this.catalogLoadingMore = false;
        this.updateCatalogPanel();
      }
    }
  }


  async saveCatalogTrack(track, { quiet = false, render = true } = {}) {
    if (!track || !['youtube-music', 'audius'].includes(track.provider)) throw new Error('Неподдерживаемый каталог.');
    const providerTrackId = String(track.providerId || track.id || '');
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(providerTrackId)) throw new Error('У каталога отсутствует корректный идентификатор.');
    const id = 'catalog:' + track.provider + ':' + providerTrackId;
    const existing = (await this.all()).find(item => String(item.id) === id);
    const record = {
      ...(existing || {}), id, title: track.title, artist: track.artist, fileName: track.title,
      mimeType: 'application/x-rim-catalog-link', size: 0, blob: null, sourceType: 'catalog-link',
      provider: track.provider, providerId: providerTrackId, permalink: track.permalink || '',
      artworkUrl: track.artworkUrl || '', duration: Number(track.duration) || 0, kind: track.kind || 'song',
      remoteUrl: track.provider === 'audius' ? this.providers.streamUrl(track) : '',
      addedAt: existing?.addedAt || new Date().toISOString(), plays: Number(existing?.plays) || 0,
      completedPlays: Number(existing?.completedPlays) || 0, listenedSeconds: Number(existing?.listenedSeconds) || 0,
      dailyPlays: existing?.dailyPlays || {}, favorite: !!existing?.favorite, lastPlayedAt: existing?.lastPlayedAt || null
    };
    await transaction('readwrite', store => store.put(record));
    this.catalogSavedIds.add(id);
    this.catalogTracks.set(String(track.id), track);
    const user = this.getUser?.();
    if (user?.id && this.client?.from) {
      const row = {
        user_id: user.id, provider: track.provider, provider_track_id: providerTrackId,
        title: track.title, artist: track.artist, artwork_url: track.artworkUrl || '',
        permalink: track.permalink || (track.provider === 'youtube-music' ? 'https://music.youtube.com/watch?v=' + providerTrackId : 'https://audius.co'),
        duration_seconds: Number(track.duration) || 0, play_count: record.plays,
        completed_plays: record.completedPlays, listened_seconds: record.listenedSeconds,
        daily_plays: record.dailyPlays, is_favorite: record.favorite, last_played_at: record.lastPlayedAt
      };
      const { error } = await this.client.from('music_catalog_saves').upsert(row, { onConflict: 'user_id,provider,provider_track_id' });
      if (error) {
        this.logger?.warn?.('music.catalog.cloud_save.failed', { message: error.message || String(error) });
        if (!quiet) this.setUploadStatus('Сохранено локально; облачная синхронизация не выполнена: ' + (error.message || 'ошибка'), false);
      } else if (!quiet) this.setUploadStatus('Добавлено в музыкальную библиотеку RIM и синхронизировано с аккаунтом.', false);
    } else if (!quiet) this.setUploadStatus('Сохранено в локальной библиотеке RIM. Войдите в аккаунт для синхронизации.', false);
    if (render) await this.render();
    return record;
  }

  async playYouTubeMusicTrack(track, { record = null } = {}) {
    if (!track?.providerId || track.provider !== 'youtube-music') throw new Error('Некорректная запись YouTube Music.');
    if (this.activeTrack) await this.finishSession(false);
    if (this.youtubeStatsTimer) clearInterval(this.youtubeStatsTimer);
    this.youtubeStatsTimer = null; this.youtubeSessionStarted = false;
    try { this.youtubePlayer?.destroy?.(); } catch { /* detached player */ }
    this.youtubePlayer = null;
    const audio = this.root?.querySelector?.('[data-player]');
    if (audio) { audio.pause(); audio.hidden = true; }
    const wrap = this.root?.querySelector?.('[data-player-wrap]');
    const title = this.root?.querySelector?.('[data-player-title]');
    const host = this.root?.querySelector?.('[data-youtube-player]');
    if (!host) throw new Error('Контейнер YouTube-плеера не найден.');
    if (wrap) wrap.hidden = false;
    if (title) title.textContent = track.artist + ' — ' + track.title;
    host.hidden = false;
    host.innerHTML = '<div id="rim-youtube-player"></div><p class="rim-youtube-player-hint">Официальный проигрыватель YouTube. Если не началось автоматически, нажмите ▶ внутри плеера.</p>';
    const saved = record || await this.saveCatalogTrack(track, { quiet: true, render: false });
    this.activeCatalogTrack = track;
    let YT;
    try {
      YT = await loadYouTubeIframeApi();
    } catch (error) {
      host.hidden = true;
      if (audio) audio.hidden = false;
      this.activeCatalogTrack = null;
      throw error;
    }
    if (!this.root?.contains?.(host)) return;
    this.youtubePlayer = new YT.Player('rim-youtube-player', {
      width: '100%', height: '270', videoId: track.providerId,
      playerVars: { playsinline: 1, rel: 0, origin: globalThis.location?.origin || '' },
      events: {
        onReady: event => { try { event.target.playVideo(); } catch { /* user can press play */ } },
        onStateChange: event => { void this.handleYouTubeStateChange(event, saved, track); },
        onError: event => { this.catalogStatus = 'YouTube не разрешил эту версию (код ' + Number(event?.data || 0) + '). Попробуйте другой результат.'; this.updateCatalogPanel(); }
      }
    });
    this.bindYouTubeMediaSession(track);
  }

  async handleYouTubeStateChange(event, record, track) {
    const state = Number(event?.data);
    if (state === 1) {
      if (this.activeTrack && String(this.activeTrack) !== String(record.id)) await this.finishSession(false);
      if (this.activeTrack !== record.id) {
        this.activeTrack = record.id; this.activeTrackRecord = record; this.sessionSeconds = 0;
        this.lastTickAt = Date.now(); this.lastPersistAt = Date.now(); this.completedForSession = false;
      }
      if (!this.youtubeSessionStarted) {
        this.youtubeSessionStarted = true;
        const day = musicDateKey();
        const dailyPlays = { ...(record.dailyPlays || {}), [day]: ((record.dailyPlays || {})[day] || 0) + 1 };
        const updated = { ...record, plays: (record.plays || 0) + 1, dailyPlays, lastPlayedAt: new Date().toISOString() };
        await this.update(record.id, { plays: updated.plays, dailyPlays, lastPlayedAt: updated.lastPlayedAt });
        this.activeTrackRecord = updated;
      }
      if (!this.youtubeStatsTimer) this.youtubeStatsTimer = setInterval(() => { void this.recordYouTubePlaybackTick(); }, 1000);
      this.catalogStatus = 'Сейчас играет: ' + track.title; this.updateCatalogPanel();
    } else if (state === 2) {
      if (this.youtubeStatsTimer) clearInterval(this.youtubeStatsTimer);
      this.youtubeStatsTimer = null; this.lastTickAt = 0; await this.persistSession(true);
    } else if (state === 0) {
      if (this.youtubeStatsTimer) clearInterval(this.youtubeStatsTimer);
      this.youtubeStatsTimer = null; await this.finishSession(true);
      this.youtubeSessionStarted = false; this.activeCatalogTrack = null;
      try { this.youtubePlayer?.destroy?.(); } catch { /* detached player */ }
      this.youtubePlayer = null;
      const host = this.root?.querySelector?.('[data-youtube-player]'); if (host) host.hidden = true;
      this.catalogStatus = 'Композиция завершена.'; this.updateCatalogPanel();
      await this.render();
    }
  }

  async recordYouTubePlaybackTick() {
    if (!this.activeTrack || !this.youtubePlayer || !this.youtubeSessionStarted) return;
    const now = Date.now();
    if (this.lastTickAt) this.sessionSeconds += Math.min(2, Math.max(0, (now - this.lastTickAt) / 1000));
    this.lastTickAt = now;
    const duration = Number(this.youtubePlayer.getDuration?.());
    const current = Number(this.youtubePlayer.getCurrentTime?.());
    if (!this.completedForSession && duration > 0 && current / duration >= 0.9) {
      const track = this.activeTrackRecord;
      if (track) {
        const completedPlays = (track.completedPlays || 0) + 1;
        await this.update(track.id, { completedPlays });
        this.activeTrackRecord = { ...track, completedPlays };
      }
      this.completedForSession = true;
    }
    await this.persistSession(false);
  }

  bindYouTubeMediaSession(track) {
    const session = globalThis.navigator?.mediaSession;
    if (!session) return;
    try {
      if (typeof globalThis.MediaMetadata === 'function') session.metadata = new globalThis.MediaMetadata({ title: track.title, artist: track.artist, album: 'YouTube Music · RIM' });
      session.setActionHandler('play', () => this.youtubePlayer?.playVideo?.());
      session.setActionHandler('pause', () => this.youtubePlayer?.pauseVideo?.());
      session.setActionHandler('nexttrack', () => this.nextTrack());
      session.setActionHandler('previoustrack', () => this.previousTrack());
    } catch { /* Media Session is optional */ }
  }

  async downloadCatalogTrack(track) {
    const url = this.providers.downloadUrl(track);
    if (!url) throw new Error('У этого источника нет публичного endpoint загрузки.');
    const response = await this.catalog.fetchImpl(url, { method: 'GET', credentials: 'omit', redirect: 'follow' });
    if (!response?.ok) throw new Error('Источник не выдал файл (HTTP ' + Number(response?.status || 0) + ').');
    const maxBytes = 20 * 1024 * 1024;
    const declared = Number(response.headers?.get?.('content-length')) || 0;
    if (declared > maxBytes) throw new Error('Файл превышает лимит хранилища RIM — 20 МБ.');
    const declaredMime = String(response.headers?.get?.('content-type') || '').split(';')[0].trim().toLowerCase();
    let blob;
    if (response.body?.getReader) {
      const reader = response.body.getReader();
      const chunks = [];
      let received = 0;
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          received += value?.byteLength || 0;
          if (received > maxBytes) {
            await reader.cancel();
            throw new Error('Файл превышает лимит 20 МБ.');
          }
          if (value?.byteLength) chunks.push(value);
        }
      } finally {
        try { reader.releaseLock(); } catch { /* reader may already be released */ }
      }
      blob = new Blob(chunks, { type: declaredMime || 'audio/mpeg' });
    } else {
      blob = await response.blob();
    }
    if (!blob?.size || blob.size > maxBytes) throw new Error('Файл пустой или превышает лимит 20 МБ.');
    let mimeType = String(blob.type || declaredMime || 'audio/mpeg').split(';')[0].trim().toLowerCase();
    if (mimeType === 'application/octet-stream') mimeType = 'audio/mpeg';
    if (mimeType === 'audio/opus') mimeType = 'audio/ogg';
    if (mimeType === 'audio/x-wav') mimeType = 'audio/wav';
    if (mimeType === 'audio/x-m4a') mimeType = 'audio/mp4';
    if (!mimeType.startsWith('audio/')) throw new Error('Источник вернул не аудиофайл.');
    if (blob.type !== mimeType) blob = new Blob([blob], { type: mimeType });
    const safeBase = [track.artist, track.title].filter(Boolean).join(' - ').replace(/[\\u0000-\\u001f\\u007f\\\\/:*?"<>|]+/g, '_').slice(0, 150) || 'RIM track';
    const extension = mimeType.includes('ogg') ? '.ogg' : mimeType.includes('mp4') ? '.m4a' : mimeType.includes('webm') ? '.webm' : mimeType.includes('wav') ? '.wav' : '.mp3';
    const record = { id: crypto.randomUUID(), title: track.title, artist: track.artist, fileName: safeBase + extension, mimeType, size: blob.size, blob, sourceType: 'downloaded-catalog', provider: track.provider, providerId: track.providerId || track.id, addedAt: new Date().toISOString(), plays: 0, completedPlays: 0, listenedSeconds: 0, dailyPlays: {}, favorite: false, lastPlayedAt: null };
    await this.requestPersistentStorage();
    await transaction('readwrite', store => store.put(record));
    let cloud = { uploaded: 0, failed: 0, skipped: 0 };
    try { cloud = await this.uploadToCloud([record]); } catch (error) { cloud.failed = 1; this.logger?.warn?.('music.catalog.download.cloud.failed', { message: error?.message || String(error) }); }
    const phoneMessage = await this.exportDownloadedTrack(record);
    await this.render();
    const cloudMessage = cloud.uploaded ? 'Файл сохранён в облачную библиотеку RIM.' : 'Локальная копия сохранена; облачная синхронизация не выполнена' + (cloud.skipped ? ' (нужен вход в аккаунт).' : '.');
    this.setUploadStatus('Готово: ' + record.fileName + '. ' + phoneMessage + ' ' + cloudMessage, false);
    return record;
  }

  async exportDownloadedTrack(record) {
    const bridge = getAndroidMusicBridge();
    if (typeof bridge?.saveAudio === 'function') {
      try {
        const base64 = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onerror = () => reject(reader.error || new Error('Не удалось подготовить аудиофайл для Android.'));
          reader.onload = () => {
            const value = String(reader.result || ''), comma = value.indexOf(',');
            if (comma < 0) reject(new Error('Не удалось прочитать аудиофайл.'));
            else resolve(value.slice(comma + 1));
          };
          reader.readAsDataURL(record.blob);
        });
        await bridge.saveAudio({ fileName: record.fileName, mimeType: record.mimeType === 'application/octet-stream' ? 'audio/mpeg' : record.mimeType, base64 });
        return 'Файл сохранён в папку Музыка/RIM на телефоне.';
      } catch (error) {
        this.logger?.warn?.('music.android.save.failed', { message: error?.message || String(error) });
      }
    }
    const url = URL.createObjectURL(record.blob);
    this.objectUrls.set('download:' + record.id, url);
    const anchor = (this.root?.ownerDocument || globalThis.document)?.createElement?.('a');
    if (!anchor) throw new Error('Браузер не поддерживает сохранение файла на устройство.');
    anchor.href = url; anchor.download = record.fileName; anchor.rel = 'noopener'; anchor.style.display = 'none';
    (this.root?.ownerDocument?.body || globalThis.document?.body)?.append(anchor);
    anchor.click(); anchor.remove();
    setTimeout(() => { URL.revokeObjectURL(url); this.objectUrls.delete('download:' + record.id); }, 60000);
    return 'Файл передан браузеру для сохранения в загрузки телефона.';
  }

  async playCatalogTrack(track) {
    if (track?.provider === 'youtube-music') return this.playYouTubeMusicTrack(track);
    if (track?.provider === 'audius') {
      const record = await this.saveCatalogTrack(track, { quiet: true, render: false });
      const audio = this.root?.querySelector?.('[data-player]');
      if (!audio) throw new Error('Аудиоплеер ещё не создан.');
      await this.play(record.id, audio);
      const wrap = this.root?.querySelector?.('[data-player-wrap]'); if (wrap) wrap.hidden = false;
      const title = this.root?.querySelector?.('[data-player-title]'); if (title) title.textContent = track.artist + ' — ' + track.title;
      return true;
    }
    if (!track || !track.isStreamable) throw new Error('Поток этой композиции недоступен.');
    const audio = this.root?.querySelector?.('[data-player]');
    const wrap = this.root?.querySelector?.('[data-player-wrap]');
    const title = this.root?.querySelector?.('[data-player-title]');
    const streamUrl = this.providers.streamUrl(track);
    if (!audio || !streamUrl) throw new Error('Не удалось подготовить аудиопоток.');
    if (this.activeTrack) await this.finishSession(false);
    audio.pause();
    this.bindAudio(audio);
    this.playbackQueue = [];
    this.currentQueueIndex = -1;
    audio.src = streamUrl;
    audio.load?.();
    this.audio = audio;
    this.activeCatalogTrack = track;
    if (wrap) wrap.hidden = false;
    if (title) title.textContent = track.artist + ' — ' + track.title;
    await audio.play();
    this.bindMediaSession(track, audio);
  }

  async convertLocalTrack(id) {
    const track = (await this.all()).find(item => String(item.id) === String(id));
    if (!track?.blob) throw new Error('Для конвертации нужен локальный аудиофайл.');
    this.setUploadStatus('Отправляем выбранный файл в настроенный сервис FFmpeg…', true);
    const convertedBlob = await this.mediaConverter.convert(track.blob);
    const converted = {
      ...track,
      id: crypto.randomUUID(),
      fileName: (track.fileName || track.title || 'audio').replace(/\.[^.]+$/, '') + '.mp3',
      mimeType: 'audio/mpeg',
      size: convertedBlob.size,
      blob: convertedBlob,
      addedAt: new Date().toISOString(),
      plays: 0,
      completedPlays: 0,
      listenedSeconds: 0,
      dailyPlays: {},
      lastPlayedAt: null
    };
    await transaction('readwrite', store => store.put(converted));
    await this.render();
    this.setUploadStatus('Готово: создана локальная MP3-копия. Исходный файл не изменён и не отправлен в облако.', false);
    return converted;
  }

  async render() {
    if (!this.root) return;
    if (this.youtubePlayer && this.youtubeSessionStarted) return;
    this.renderSequence = (this.renderSequence || 0) + 1;
    const sequence = this.renderSequence;
    if (!this.root.querySelector?.('.rim-local-music')) {
      this.root.innerHTML = `<section class="rim-local-music rim-music-loading" role="status" aria-live="polite"><header class="rim-local-music-head"><div><h1>Музыка</h1><p>Загружаем вашу библиотеку…</p></div></header><div class="rim-music-loading-indicator">Подготавливаем локальные файлы и облачную библиотеку</div></section>`;
    }

    // Render the local library first. A slow or unavailable cloud query must
    // never leave the music tab as a blank screen.
    const localTracks = await this.all();
    if (sequence !== this.renderSequence) return;
    this.renderTracks(localTracks, sequence);

    // Cloud tracks enrich the already-visible local library asynchronously.
    void this.remoteTracks().then(remoteTracks => {
      if (sequence !== this.renderSequence || !Array.isArray(remoteTracks) || !remoteTracks.length) return;
      const merged = new Map(localTracks.map(track => [String(track.id), track]));
      for (const track of remoteTracks) {
        if (!merged.has(String(track.id))) merged.set(String(track.id), track);
      }
      this.renderTracks([...merged.values()], sequence);
    }).catch(error => {
      this.logger?.warn?.('music.cloud.refresh.failed', { message: error?.message || String(error) });
    });
  }

  renderTracks(all, sequence) {
    if (!this.root || sequence !== this.renderSequence) return;
    for (const track of all) {
      if (track?.sourceType === 'catalog-link' && ['youtube-music', 'audius'].includes(track.provider) && track.providerId) {
        this.catalogSavedIds.add('catalog:' + track.provider + ':' + track.providerId);
      }
    }
    const q = this.query.trim().toLocaleLowerCase('ru');
    const tracks = all.filter(t => (this.filter === 'all' || (this.filter === 'favorites' && t.favorite) || (this.filter === 'top' && (t.plays || 0) > 0)) && (!q || `${t.title} ${t.artist} ${t.fileName}`.toLocaleLowerCase('ru').includes(q)));
    const stats = summarizeMusic(all); const { starts: plays, completed, today: todayPlays, week: weekPlays } = stats;
    const favorites = stats.favoriteCount; const durationLabel = formatListeningTime(stats.listenedSeconds);
    const dailyMax = Math.max(1, ...stats.dailyLast7.map(day => day.plays));
    const topTracks = stats.topTracks.map((track, index) => `<div class="rim-music-top-track"><span>${index + 1}</span><b>${this.escape(track.title)}</b><small>${this.escape(track.artist)} · ${track.plays || 0} запусков</small></div>`).join('');
    const artistStats = stats.topArtists.map(a => `<span>${this.escape(a.artist)} · ${a.plays} запусков</span>`).join('');
    const weeklyBars = stats.dailyLast7.map(day => `<div class="rim-music-day"><div class="rim-music-bar-track"><i style="height:${Math.max(3, Math.round((day.plays / dailyMax) * 100))}%"></i></div><small>${this.escape(day.label)}</small><b>${day.plays}</b></div>`).join('');
    this.root.innerHTML = `<section class="rim-local-music"><header class="rim-local-music-head"><div><h1>Музыкальная библиотека</h1><p>Локальные файлы, личная облачная библиотека и прямой эфир интернет-радио.</p></div><button class="icon-btn" type="button" data-close>×</button></header><section class="rim-music-catalog" aria-labelledby="rimMusicCatalogTitle"><h2 id="rimMusicCatalogTitle">Поиск по музыкальным каталогам</h2><p>Audius предоставляет прямое воспроизведение и запрос загрузки у источника. YouTube Music показывает варианты песен и видеоверсий и воспроизводит их во встроенном официальном плеере. RIM сохраняет ссылку и статистику, но не скачивает YouTube-аудио.</p><form data-catalog-search-form><input class="field" type="search" maxlength="160" placeholder="Название, исполнитель или альбом" aria-label="Поиск музыки в Audius и YouTube Music" value="${this.escape(this.catalogQuery)}" data-catalog-query><button class="action-btn" type="submit">Найти</button></form><div data-catalog-status role="status" aria-live="polite">${this.escape(this.catalogStatus)}</div><div data-catalog-results>${this.renderCatalogResults()}</div></section><div class="rim-local-music-actions"><button class="primary-btn" type="button" data-link-folder>＋ Подключить папку без копирования</button><button class="action-btn" type="button" data-refresh-folders>Обновить подключённые папки</button><button class="action-btn" type="button" data-native-scan hidden>Сканировать Android</button><label class="action-btn rim-file-pick">Добавить файлы (копирование)<input type="file" accept="audio/*,.mp3,.m4a,.aac,.ogg,.opus,.wav,.flac" multiple hidden data-files></label><label class="action-btn rim-file-pick">Импортировать папку (копирование)<input type="file" accept="audio/*" webkitdirectory directory multiple hidden data-folder></label></div><div class="rim-music-upload-status" data-music-status role="status" aria-live="polite" hidden><span data-status-text></span><progress data-status-progress max="100" value="0" hidden></progress></div><section class="rim-music-insights" aria-label="Статистика прослушиваний"><div class="rim-music-insights-head"><div><h2>Ваша музыкальная статистика</h2><p>История воспроизведения из локальной и облачной библиотеки</p></div><span class="rim-music-period-chip">Последние 7 дней</span></div><div class="rim-music-kpis"><article><span>Время прослушивания</span><strong>${durationLabel}</strong><small>${formatListeningTime(stats.averageListenSeconds)} в среднем за запуск</small></article><article><span>Запуски</span><strong>${plays}</strong><small>${todayPlays} сегодня · ${weekPlays} за 7 дней</small></article><article><span>Дослушано</span><strong>${stats.completionRate}%</strong><small>${completed} завершённых прослушиваний</small></article><article><span>В библиотеке</span><strong>${all.length}</strong><small>${favorites} избранных · ${stats.catalogTrackCount || 0} каталоговых</small></article></div><section class="rim-music-analytics"><div class="rim-music-analytics-head"><b>Активность за неделю</b><span>${weekPlays} запусков</span></div><div class="rim-music-week-chart">${weeklyBars}</div><div class="rim-music-lists"><section><b>Чаще всего слушаете</b>${topTracks || '<small>Статистика появится после прослушивания</small>'}</section><section><b>Любимые исполнители</b>${artistStats || '<small>Добавьте музыку, чтобы увидеть статистику</small>'}</section></div></section><div class="rim-music-storage-footnote">Локальные загрузки: ${formatBytes(stats.totalBytes)} · Треков с аудиофайлом: ${stats.downloadedTrackCount || 0}</div></section><div class="rim-local-filters"><button class="action-btn ${this.filter==='all'?'active':''}" data-filter="all">Все</button><button class="action-btn ${this.filter==='favorites'?'active':''}" data-filter="favorites">★ Избранное</button><button class="action-btn ${this.filter==='top'?'active':''}" data-filter="top">Часто слушаю</button></div><input class="field" type="search" placeholder="Поиск по названию или исполнителю" value="${this.escape(this.query)}" data-search><div class="rim-local-player" data-player-wrap hidden><div class="rim-local-player-title" data-player-title>Выберите трек</div><audio controls preload="metadata" data-player></audio><div class="rim-youtube-player-shell" data-youtube-player hidden></div></div><div class="rim-music-playback-actions"><label>Плейлист <select class="field" data-playlist-select><option value="">Выберите плейлист</option>${this.playlists.map(item => `<option value="${this.escape(item.id)}">${this.escape(item.name)}</option>`).join('')}</select></label><button class="action-btn" type="button" data-play-playlist>▶ Слушать плейлист</button><button class="action-btn" type="button" data-previous>Предыдущий</button><button class="action-btn" type="button" data-next>Следующий трек</button><button class="action-btn" type="button" data-repeat>Повтор: ${this.repeatMode === 'off' ? 'выкл.' : this.repeatMode === 'all' ? 'всё' : 'один'}</button><button class="action-btn" type="button" data-create-playlist>＋ Создать плейлист из списка</button></div><div class="rim-local-track-list">${tracks.map(t => `<article class="rim-local-track"><div class="rim-local-track-top"><button class="rim-local-track-toggle" data-expand="${t.id}" aria-expanded="${this.expanded.has(t.id)}">${this.expanded.has(t.id) ? '⌄' : '›'}</button><div class="rim-local-track-title"><b>${this.escape(t.title)}</b><small>${this.escape(t.artist)} · ${(t.size / 1048576).toFixed(1)} МБ</small></div><button class="action-btn" data-play="${t.id}">▶</button><button class="action-btn" data-fav="${t.id}">${t.favorite ? '★' : '☆'}</button></div><div class="rim-local-track-details" ${this.expanded.has(t.id) ? '' : 'hidden'}><div data-track-stats="${t.id}">${t.plays || 0} запусков · ${t.completedPlays || 0} полных · ${Math.floor((t.listenedSeconds || 0) / 60)} мин</div><div>Добавлен: ${new Date(t.addedAt).toLocaleDateString('ru-RU')}</div><div>Последнее прослушивание: ${t.lastPlayedAt ? new Date(t.lastPlayedAt).toLocaleString('ru-RU') : '—'}</div><button class="action-btn danger-btn" data-remove="${t.id}">Удалить с устройства</button>${this.mediaConverter.enabled && t.blob ? `<button class="action-btn" type="button" data-convert="${t.id}" title="Отправить выбранный файл на сервер для конвертации">⇄ MP3</button>` : ''}</div></article>`).join('') || `<div class="empty-state">${all.length ? 'Ничего не найдено.' : 'Музыкальная библиотека пуста. Выберите аудиофайлы на телефоне.'}</div>`}</div></section>`;
    this.root.append(this.radioPlayer.element);
    const sectionNav = document.createElement('nav');
    sectionNav.className = 'rim-music-bottom-nav';
    sectionNav.setAttribute('aria-label', 'Разделы музыки');
    sectionNav.innerHTML = '<button type="button" data-music-section="player" aria-pressed="true"><span aria-hidden="true">♫</span><b>Плеер</b></button><button type="button" data-music-section="radio" aria-pressed="false"><span aria-hidden="true">◉</span><b>Радио</b></button>';
    this.root.append(sectionNav);
    sectionNav.addEventListener('click', event => {
      const button = event.target.closest?.('[data-music-section]');
      if (button) this.setActiveSection(button.dataset.musicSection);
    });
    this.setActiveSection(this.activeSection);
    this.root.querySelectorAll('[data-filter]').forEach(b => b.addEventListener('click', () => { this.filter = b.dataset.filter; this.render(); }));
    this.root.querySelector('[data-catalog-search-form]')?.addEventListener('submit', event => {
      event.preventDefault();
      const query = this.root.querySelector('[data-catalog-query]')?.value || '';
      void this.searchCatalog(query);
    });
    this.root.querySelector('[data-catalog-results]')?.addEventListener('click', event => {
      const moreButton = event.target.closest?.('[data-catalog-more]');
      const playButton = event.target.closest?.('[data-catalog-play]');
      const downloadButton = event.target.closest?.('[data-catalog-download]');
      const saveButton = event.target.closest?.('[data-catalog-save]');
      const metadataButton = event.target.closest?.('[data-catalog-metadata]');
      if (moreButton) void this.loadMoreCatalog();
      if (playButton) {
        const track = this.catalogTracks.get(String(playButton.dataset.catalogPlay));
        playButton.disabled = true;
        void this.playCatalogTrack(track).catch(error => {
          this.catalogStatus = error?.message || 'Не удалось запустить воспроизведение.';
          this.updateCatalogPanel();
        }).finally(() => { if (playButton.isConnected) playButton.disabled = false; });
      }
      if (metadataButton) {
        const track = this.catalogTracks.get(String(metadataButton.dataset.catalogMetadata));
        metadataButton.disabled = true;
        void this.providers.lookupMetadata(track, { signal: this.catalogAbortController?.signal }).then(match => {
          if (match) {
            this.catalogMetadata.set(String(track.id), match);
            this.catalogStatus = 'Метаданные MusicBrainz сопоставлены с композицией.';
          } else {
            this.catalogStatus = 'MusicBrainz не нашёл достаточно точного совпадения.';
          }
          this.updateCatalogPanel();
        }).catch(error => {
          this.catalogStatus = error?.message || 'Не удалось сверить метаданные.';
          this.updateCatalogPanel();
        });
      }
      if (saveButton) {
        const track = this.catalogTracks.get(String(saveButton.dataset.catalogSave)); saveButton.disabled = true;
        void this.saveCatalogTrack(track).then(() => { this.catalogStatus = 'Композиция сохранена в библиотеке RIM.'; this.updateCatalogPanel(); }).catch(error => { this.catalogStatus = error?.message || 'Не удалось сохранить композицию.'; this.updateCatalogPanel(); }).finally(() => { if (saveButton.isConnected) saveButton.disabled = false; });
      }
      if (downloadButton) {
        const track = this.catalogTracks.get(String(downloadButton.dataset.catalogDownload)); downloadButton.disabled = true;
        void this.downloadCatalogTrack(track).catch(error => { this.catalogStatus = error?.message || 'Не удалось скачать композицию.'; this.updateCatalogPanel(); this.setUploadStatus(this.catalogStatus, false); }).finally(() => { if (downloadButton.isConnected) downloadButton.disabled = false; });
      }
    });
    this.root.querySelector('[data-close]')?.addEventListener('click', () => { this.dispose(); this.root.innerHTML = ''; document.getElementById('app')?.classList.remove('rim-feature-hidden'); });
    const linkFolderButton = this.root.querySelector('[data-link-folder]');
    if (typeof globalThis.showDirectoryPicker !== 'function' && linkFolderButton) linkFolderButton.hidden = true;
    linkFolderButton?.addEventListener('click', async () => {
      try {
        const handle = await globalThis.showDirectoryPicker({ mode: 'read' });
        const count = await this.addDirectoryHandle(handle);
        this.setUploadStatus(`Подключено: ${count} аудиофайлов. Исходные файлы не копировались и остаются в выбранной папке.`, false);
      } catch (error) {
        if (error?.name === 'AbortError') return;
        this.setUploadStatus(`Не удалось подключить папку: ${error?.message || String(error)}`, false);
        this.logger?.warn?.('music.directory.link.failed', { message: error?.message || String(error) });
      }
    });
    this.root.querySelector('[data-refresh-folders]')?.addEventListener('click', async () => {
      try {
        const result = await this.refreshLinkedDirectories();
        this.setUploadStatus(`Проверка завершена. Новых или обновлённых файлов: ${result.imported}. Папок без разрешения: ${result.denied}.`, false);
      } catch (error) { this.setUploadStatus(error?.message || 'Не удалось обновить подключённые папки.', false); }
    });
    const nativeScanButton = this.root.querySelector('[data-native-scan]');
    const nativeBridge = getAndroidMusicBridge();
    if (!nativeBridge?.listAudio && nativeScanButton) nativeScanButton.hidden = true;
    nativeScanButton?.addEventListener('click', async () => {
      try {
        const count = await this.importNativeLibrary();
        this.setUploadStatus(`Android MediaStore: обнаружено ${count} аудиофайлов${this.nativeLibraryTruncated ? ' (первые 50 000; библиотека очень большая)' : ''}. Файлы не копировались.`, false);
      } catch (error) {
        this.setUploadStatus(error?.message || 'Не удалось прочитать Android MediaStore.', false);
        this.logger?.warn?.('music.native.scan.failed', { message: error?.message || String(error) });
      }
    });

    const add = async input => {
      const files = input.files || [];
      try {
        const count = await this.addFiles(files);
        this.logger?.info?.('music.files.added', { count });
      } catch (error) {
        this.setUploadStatus(`Не удалось сохранить файлы: ${error?.message || String(error)}`, false);
        this.logger?.error?.('music.files.add.failed', error);
      } finally {
        input.value = '';
      }
    };
    this.root.querySelector('[data-files]')?.addEventListener('change', e => add(e.currentTarget)); this.root.querySelector('[data-folder]')?.addEventListener('change', e => add(e.currentTarget));
    this.root.querySelector('[data-search]')?.addEventListener('input', e => { this.query = e.target.value; const pos = e.target.selectionStart; this.render().then(() => { const n = this.root.querySelector('[data-search]'); n?.focus(); n?.setSelectionRange(pos, pos); }); });
    this.root.querySelectorAll('[data-expand]').forEach(b => b.addEventListener('click', () => { const id = b.dataset.expand; this.expanded.has(id) ? this.expanded.delete(id) : this.expanded.add(id); this.render(); }));
    this.root.querySelectorAll('[data-fav]').forEach(b => b.addEventListener('click', async () => { const t = (await this.allMerged()).find(x => x.id === b.dataset.fav); await this.update(t.id, { favorite: !t.favorite }); await this.render(); }));
    this.root.querySelectorAll('[data-convert]').forEach(button => button.addEventListener('click', async () => {
      button.disabled = true;
      try {
        await this.convertLocalTrack(button.dataset.convert);
      } catch (error) {
        this.setUploadStatus('Не удалось преобразовать файл: ' + (error?.message || String(error)), false);
        this.logger?.warn?.('music.convert.failed', { message: error?.message || String(error) });
      } finally {
        button.disabled = false;
      }
    }));
    this.root.querySelectorAll('[data-remove]').forEach(b => b.addEventListener('click', async () => { if (confirm('Удалить этот локальный файл из библиотеки РИМа? Исходный файл в папке телефона не изменится.')) await this.remove(b.dataset.remove); }));
    this.root.querySelectorAll('[data-play]').forEach(b => b.addEventListener('click', async () => { const wrap = this.root.querySelector('[data-player-wrap]'); const audio = this.root.querySelector('[data-player]'); const track = (await this.allMerged()).find(x => String(x.id) === String(b.dataset.play)); if (!track) return; wrap.hidden = false; this.root.querySelector('[data-player-title]').textContent = `${track.artist} — ${track.title}`; try { await this.play(track.id, audio); } catch (e) { this.logger?.warn?.('music.play.failed', { message: e.message }); alert('Не удалось воспроизвести файл: ' + e.message); } }));
    this.root.querySelector('[data-create-playlist]')?.addEventListener('click', async () => { try { await this.createPlaylist(tracks); } catch (error) { alert(error?.message || 'Не удалось создать плейлист.'); } });
    this.root.querySelector('[data-play-playlist]')?.addEventListener('click', async () => { const id = this.root.querySelector('[data-playlist-select]')?.value; try { await this.playPlaylist(id); } catch (error) { alert(error?.message || 'Не удалось запустить плейлист.'); } });
    this.root.querySelector('[data-previous]')?.addEventListener('click', () => { this.previousTrack().catch(error => this.logger?.warn?.('music.queue.previous.failed', { message: error?.message || String(error) })); });
    this.root.querySelector('[data-next]')?.addEventListener('click', () => { this.nextTrack().catch(error => this.logger?.warn?.('music.queue.next.failed', { message: error?.message || String(error) })); });
    this.root.querySelector('[data-repeat]')?.addEventListener('click', event => { const mode = this.toggleRepeat(); event.currentTarget.textContent = `Повтор: ${mode === 'off' ? 'выкл.' : mode === 'all' ? 'всё' : 'один'}`; });
  }

  async uploadToCloud(records) {
    const user = this.getUser?.();
    const client = this.client;
    if (!user?.id || !client?.storage || !records?.length) {
      return { uploaded: 0, failed: 0, skipped: records?.length || 0 };
    }
    let uploaded = 0;
    let failed = 0;
    for (let index = 0; index < records.length; index += 1) {
      const record = records[index];
      this.setUploadStatus('Облачная копия: файл ' + (index + 1) + ' из ' + records.length, true, Math.round(index / records.length * 100));
      try {
        const safeName = String(record.fileName || 'track').replace(/[^a-zA-Z0-9._-]+/g, '_');
        const path = user.id + '/music/' + record.id + '-' + safeName;
        if (!record.blob) {
          failed += 1;
          this.setUploadStatus('Облачная копия: ' + (index + 1) + ' из ' + records.length, true, Math.round((index + 1) / records.length * 100));
          continue;
        }
        const { error: up } = await client.storage.from('music-library').upload(path, record.blob, {
          contentType: record.mimeType || 'audio/mpeg',
          upsert: false
        });
        if (up) {
          failed += 1;
          this.logger?.warn?.('music.cloud.storage', { message: up.message });
          this.setUploadStatus('Облачная копия: ' + (index + 1) + ' из ' + records.length, true, Math.round((index + 1) / records.length * 100));
          continue;
        }
        const { error: rowError } = await client.from('music_tracks').insert({
          id: record.id,
          user_id: user.id,
          title: record.title,
          artist: record.artist,
          file_path: path,
          visibility: 'private',
          file_size: record.size,
          play_count: record.plays,
          completed_plays: record.completedPlays,
          listened_seconds: record.listenedSeconds,
          daily_plays: record.dailyPlays,
          is_favorite: record.favorite,
          last_played_at: record.lastPlayedAt
        });
        if (rowError) {
          await client.storage.from('music-library').remove([path]);
          throw rowError;
        }
        uploaded += 1;
      } catch (error) {
        failed += 1;
        this.logger?.warn?.('music.cloud.row', { message: error?.message || String(error) });
      }
      this.setUploadStatus('Облачная копия: ' + (index + 1) + ' из ' + records.length, true, Math.round((index + 1) / records.length * 100));
    }
    return { uploaded, failed, skipped: 0 };
  }

  async remoteTracks() {
    const user = this.getUser?.(), client = this.client;
    if (!user?.id || !client?.from) return [];
    const result = [];
    try {
      let sharedAccessReady = false;
      if (typeof client.rpc === 'function') { const readiness = await client.rpc('rim_music_shared_tracks_ready'); sharedAccessReady = !readiness?.error && readiness?.data === true; }
      let query = client.from('music_tracks').select('id,user_id,title,artist,file_path,file_size,play_count,completed_plays,listened_seconds,daily_plays,is_favorite,last_played_at');
      if (!sharedAccessReady) query = query.eq('user_id', user.id);
      const { data, error } = await query.order('title').limit(200);
      if (error) throw error;
      this.remoteTrackOwners ||= new Map();
      for (const row of data || []) {
        this.remoteTrackOwners.set(String(row.id), String(row.user_id));
        if (!row.file_path) continue;
        result.push({ id: row.id, userId: row.user_id, title: row.title || 'Трек', artist: row.artist || 'Неизвестный исполнитель', fileName: row.file_path, mimeType: 'audio/mpeg', size: Number(row.file_size) || 0, remotePath: row.file_path, blob: null, addedAt: new Date().toISOString(), plays: Number(row.play_count) || 0, completedPlays: Number(row.completed_plays) || 0, listenedSeconds: Number(row.listened_seconds) || 0, dailyPlays: row.daily_plays || {}, favorite: !!row.is_favorite, lastPlayedAt: row.last_played_at || null, cloudOnly: true });
      }
    } catch (error) { this.logger?.warn?.('music.cloud.list', { message: error?.message || String(error) }); }
    try {
      const { data, error } = await client.from('music_catalog_saves')
        .select('id,user_id,provider,provider_track_id,title,artist,artwork_url,permalink,duration_seconds,play_count,completed_plays,listened_seconds,daily_plays,is_favorite,last_played_at,created_at')
        .eq('user_id', user.id).order('last_played_at', { ascending: false }).limit(200);
      if (error) throw error;
      for (const row of data || []) {
        const id = 'catalog:' + row.provider + ':' + row.provider_track_id;
        const record = { id, userId: row.user_id, title: row.title, artist: row.artist || 'Неизвестный исполнитель', fileName: row.title, mimeType: 'application/x-rim-catalog-link', size: 0, blob: null, sourceType: 'catalog-link', provider: row.provider, providerId: row.provider_track_id, artworkUrl: row.artwork_url || '', permalink: row.permalink, duration: Number(row.duration_seconds) || 0, kind: 'song', remoteUrl: row.provider === 'audius' ? this.providers.streamUrl({ id: row.provider_track_id, provider: 'audius' }) : '', addedAt: row.created_at || new Date().toISOString(), plays: Number(row.play_count) || 0, completedPlays: Number(row.completed_plays) || 0, listenedSeconds: Number(row.listened_seconds) || 0, dailyPlays: row.daily_plays || {}, favorite: !!row.is_favorite, lastPlayedAt: row.last_played_at || null, cloudOnly: true };
        result.push(record); this.catalogSavedIds.add(id);
      }
    } catch (error) { this.logger?.warn?.('music.catalog.cloud_list.failed', { message: error?.message || String(error) }); }
    return result;
  }
  async allMerged() {
    const local = await this.all();
    const remote = await this.remoteTracks();
    const map = new Map(local.map(track => [String(track.id), track]));
    for (const track of remote) {
      if (!map.has(String(track.id))) map.set(String(track.id), track);
    }
    return [...map.values()];
  }

  escape(value) { return String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
}
