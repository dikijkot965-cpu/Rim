import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('music renders a visible loading state and local tracks before cloud hydration', async () => {
  const source = await readFile(new URL('../src/features/local-music.js', import.meta.url), 'utf8');
  const start = source.indexOf('  async render() {');
  const end = source.indexOf('  renderTracks(all, sequence)', start);
  assert.ok(start >= 0 && end > start);
  const render = source.slice(start, end);
  assert.match(render, /rim-music-loading/);
  assert.match(render, /const localTracks = await this\.all\(\)/);
  assert.ok(render.indexOf('this.renderTracks(localTracks, sequence)') < render.indexOf('this.remoteTracks()'));
  assert.doesNotMatch(render, /await this\.allMerged\(\)/);
});

test('cloud music failures do not replace the already rendered local library', async () => {
  const source = await readFile(new URL('../src/features/local-music.js', import.meta.url), 'utf8');
  const start = source.indexOf('  async render() {');
  const end = source.indexOf('  renderTracks(all, sequence)', start);
  const render = source.slice(start, end);
  assert.match(render, /void this\.remoteTracks\(\)\.then/);
  assert.match(render, /music\.cloud\.refresh\.failed/);
});


test('local music requests persistent browser storage and exposes upload status', async () => {
  const source = await readFile(new URL('../src/features/local-music.js', import.meta.url), 'utf8');
  assert.match(source, /async requestPersistentStorage\(\)/);
  assert.match(source, /navigator\?\.storage/);
  assert.match(source, /storage\.persist\(\)/);
  assert.match(source, /data-music-status/);
  assert.match(source, /aria-live="polite"/);
  assert.ok(source.indexOf("store.put(record)") < source.indexOf("this.uploadToCloud(records)"));
});

test('cloud music upload reports uploaded and failed item counts', async () => {
  const source = await readFile(new URL('../src/features/local-music.js', import.meta.url), 'utf8');
  assert.match(source, /return \{ uploaded, failed, skipped: 0 \}/);
  assert.match(source, /cloud\.uploaded/);
  assert.match(source, /cloud\.failed/);
});


test('music workspace exposes Audius catalog search and provider-direct actions', async () => {
  const source = await readFile(new URL('../src/features/local-music.js', import.meta.url), 'utf8');
  assert.match(source, /data-catalog-search-form/);
  assert.match(source, /async searchCatalog\(query\)/);
  assert.match(source, /this\.providers\.streamUrl\(track\)/);
  assert.match(source, /this\.providers\.downloadUrl\(track\)/);
  assert.match(source, /this\.renderCatalogResults\(\)/);
});

test('music catalog ignores stale asynchronous search responses', async () => {
  const source = await readFile(new URL('../src/features/local-music.js', import.meta.url), 'utf8');
  assert.match(source, /const sequence = \+\+this\.catalogSearchSequence/);
  assert.match(source, /if \(sequence !== this\.catalogSearchSequence\) return \[\]/);
});

test('external catalog exposes provider-supported download actions and paginates Audius results', async () => {
  const source = await readFile(new URL('../src/features/local-music.js', import.meta.url), 'utf8');
  const catalog = await readFile(new URL('../src/features/audius-catalog.js', import.meta.url), 'utf8');
  assert.match(source, /data-catalog-download/);
  assert.match(source, /this\.providers\.downloadUrl\(track\)/);
  assert.doesNotMatch(source, /Загрузка: недоступна/);
  assert.ok(catalog.includes('downloadUrl(track)'));
  assert.doesNotMatch(catalog.slice(catalog.indexOf('downloadUrl(track)')), /isDownloadable/);
  assert.match(source, /data-catalog-more/);
  assert.ok(source.includes('async loadMoreCatalog()'));
  assert.ok(source.includes('offset: this.catalogOffset'));
  assert.ok(source.includes("this.catalogHasMore = rows.filter(track => track.provider === 'audius').length === 30"));
});

test('catalog download feedback does not claim provider success and errors are not mislabeled as empty results', async () => {
  const source = await readFile(new URL('../src/features/local-music.js', import.meta.url), 'utf8');
  assert.match(source, /async downloadCatalogTrack\(track\)/);
  assert.match(source, /this\.uploadToCloud\(\[record\]\)/);
  assert.match(source, /exportDownloadedTrack\(record\)/);
  assert.ok(source.includes("this.catalogStatus.includes('Совпадений')"));
  assert.doesNotMatch(source, /!rows && this.catalogStatus && !this.catalogLoading/);
});

test('catalog pagination ignores results from a superseded search', async () => {
  const source = await readFile(new URL('../src/features/local-music.js', import.meta.url), 'utf8');
  const start = source.indexOf('  async loadMoreCatalog()');
  const end = source.indexOf('  async playCatalogTrack(track)', start);
  const method = source.slice(start, end);
  assert.match(method, /const sequence = this\.catalogSearchSequence/);
  assert.match(method, /if \(sequence !== this\.catalogSearchSequence \|\| query !== this\.catalogQuery\) return \[\]/);
});

test('music workspace combines Audius and optional YouTube Music metadata providers', async () => {
  const source = await readFile(new URL('../src/features/local-music.js', import.meta.url), 'utf8');
  const registry = await readFile(new URL('../src/features/music-provider-registry.js', import.meta.url), 'utf8');
  assert.match(source, /new MusicProviderRegistry\(\{ audius: this\.catalog, logger \}\)/);
  assert.match(source, /this\.providers\.search\(normalized/);
  assert.match(source, /playYouTubeMusicTrack\(track\)/);
  assert.match(source, /data-youtube-player/);
  assert.match(source, /data-catalog-save/);
  assert.match(source, /music_catalog_saves/);
  assert.match(registry, /Promise\.allSettled/);
  assert.match(registry, /providerFailures/);
});

test('YouTube Music results expose on-demand MusicBrainz matching without auto-enriching every search', async () => {
  const source = await readFile(new URL('../src/features/local-music.js', import.meta.url), 'utf8');
  const registry = await readFile(new URL('../src/features/music-provider-registry.js', import.meta.url), 'utf8');
  assert.match(source, /data-catalog-metadata/);
  assert.match(source, /this\.providers\.lookupMetadata\(track/);
  assert.match(source, /this\.catalogMetadata\.set/);
  assert.match(registry, /async lookupMetadata\(track/);
});

test('local MP3 conversion is opt-in and preserves the original file', async () => {
  const source = await readFile(new URL('../src/features/local-music.js', import.meta.url), 'utf8');
  assert.match(source, /new MusicMediaConverter\(\{ logger \}\)/);
  assert.match(source, /data-convert="\$\{t\.id\}"/);
  assert.match(source, /async convertLocalTrack\(id\)/);
  assert.match(source, /Исходный файл не изменён и не отправлен в облако/);
});


test('directory linking persists file handles and metadata without copying audio bytes', async () => {
  const source = await readFile(new URL('../src/features/local-music.js', import.meta.url), 'utf8');
  assert.match(source, /const DB_VERSION = 3/);
  assert.match(source, /createObjectStore\(SOURCES, \{ keyPath: 'id' \}\)/);
  assert.match(source, /showDirectoryPicker/);
  assert.match(source, /fileHandle: entry/);
  assert.match(source, /blob: null/);
  assert.match(source, /sourceType: 'file-system-access'/);
  assert.match(source, /queryPermission\(\{ mode: 'read' \}\)/);
  assert.match(source, /requestPermission\(\{ mode: 'read' \}\)/);
});

test('linked directory refresh is explicit and bounded, and file-handle playback rechecks permission', async () => {
  const source = await readFile(new URL('../src/features/local-music.js', import.meta.url), 'utf8');
  assert.match(source, /async refreshLinkedDirectories\(\)/);
  assert.match(source, /const maxEntries = 15000/);
  assert.match(source, /depth > 16/);
  assert.match(source, /await track\.fileHandle\.getFile\(\)/);
  assert.match(source, /Доступ к исходному файлу отозван/);
});

test('Android MediaStore discovery is isolated behind an explicit native bridge and keeps content URIs', async () => {
  const source = await readFile(new URL('../src/features/local-music.js', import.meta.url), 'utf8');
  const native = await readFile(new URL('../native/android/app/src/main/java/app/rim/music/RimMusicBridge.kt', import.meta.url), 'utf8');
  assert.match(source, /getAndroidMusicBridge\(\)/);
  assert.match(source, /async importNativeLibrary\(\)/);
  assert.match(source, /sourceType: 'android-media-store'/);
  assert.match(source, /sourceUri: String\(row\.uri \|\| row\.contentUri\)/);
  assert.match(source, /url = track\.sourceUri/);
  assert.match(native, /MediaStore\.Audio\.Media\.EXTERNAL_CONTENT_URI/);
  assert.match(native, /READ_MEDIA_AUDIO/);
  assert.match(native, /READ_EXTERNAL_STORAGE/);
  assert.match(native, /WebViewCompat\.addWebMessageListener/);
  assert.match(native, /setOf\(originRule\)/);
  assert.match(native, /if \(!isMainFrame \|\| !sameOrigin/);
  assert.doesNotMatch(native, /@JavascriptInterface/);
});

test('external local sources never upload file handles or mutate another cloud track', async () => {
  const source = await readFile(new URL('../src/features/local-music.js', import.meta.url), 'utf8');
  assert.match(source, /!\['file-system-access', 'android-media-store'\]\.includes\(localRecord\?\.sourceType\)/);
  assert.match(source, /исходные файлы не копировались/i);
  assert.match(source, /Файлы не копировались/);
});


test('file-handle object URLs are released when playback switches tracks', async () => {
  const source = await readFile(new URL('../src/features/local-music.js', import.meta.url), 'utf8');
  assert.match(source, /previousTrack\?\.remotePath \|\| previousTrack\?\.fileHandle/);
  assert.match(source, /URL\.revokeObjectURL\(previousUrl\)/);
});

test('playback does not trigger a late permission prompt outside the user gesture', async () => {
  const source = await readFile(new URL('../src/features/local-music.js', import.meta.url), 'utf8');
  const start = source.indexOf('  async play(id, audio, { preserveQueue = false } = {})');
  const end = source.indexOf('  renderCatalogResults()', start);
  const play = source.slice(start, end);
  assert.match(play, /permission !== 'granted'/);
  assert.doesNotMatch(play, /fileHandle\.requestPermission/);
});


test('native Android export is attempted after the IndexedDB copy is saved', async () => {
  const source = await readFile(new URL('../src/features/local-music.js', import.meta.url), 'utf8');
  const bridge = await readFile(new URL('../src/features/android-music-bridge.js', import.meta.url), 'utf8');
  assert.ok(source.includes('bridge?.saveAudio'));
  assert.ok(source.includes('Музыка/RIM'));
  assert.match(bridge, /saveAudio: \(/);
});


test('Audius downloads are streamed with a strict size bound before IndexedDB and cloud storage', async () => {
  const source = await readFile(new URL('../src/features/local-music.js', import.meta.url), 'utf8');
  assert.match(source, /response\.body\?\.getReader/);
  assert.match(source, /received > maxBytes/);
  assert.match(source, /this\.uploadToCloud\(\[record\]\)/);
  assert.match(source, /exportDownloadedTrack\(record\)/);
});


test('YouTube Music embeds the official player and records real playback sessions', async () => {
  const source = await readFile(new URL('../src/features/local-music.js', import.meta.url), 'utf8');
  assert.match(source, /new YT\.Player/);
  assert.match(source, /handleYouTubeStateChange/);
  assert.match(source, /recordYouTubePlaybackTick/);
  assert.match(source, /completedForSession/);
  assert.match(source, /music_catalog_saves/);
});

test('music analytics dashboard separates offline files from saved catalog links', async () => {
  const source = await readFile(new URL('../src/features/local-music.js', import.meta.url), 'utf8');
  const stats = await readFile(new URL('../src/domain/music-statistics.js', import.meta.url), 'utf8');
  assert.match(source, /rim-music-kpis/);
  assert.match(source, /rim-music-week-chart/);
  assert.match(source, /downloadedTrackCount/);
  assert.match(stats, /catalogTrackCount/);
  assert.match(stats, /downloadedTrackCount/);
});


test('active YouTube playback survives unrelated workspace rerenders and is released on track switch', async () => {
  const source = await readFile(new URL('../src/features/local-music.js', import.meta.url), 'utf8');
  assert.match(source, /if \(this\.youtubePlayer && this\.youtubeSessionStarted\) return/);
  assert.match(source, /this\.youtubePlayer\?\.destroy\?\.\(\)/);
  assert.match(source, /await this\.render\(\)/);
});


test('saved catalog links hydrate the saved marker and cloud-only playback statistics update the catalog table', async () => {
  const source = await readFile(new URL('../src/features/local-music.js', import.meta.url), 'utf8');
  assert.match(source, /this\.catalogSavedIds\.add\('catalog:' \+ track\.provider \+ ':' \+ track\.providerId\)/);
  assert.match(source, /if \(!localRecord && this\.activeTrackRecord/);
  assert.match(source, /localRecord\?\.sourceType === 'catalog-link'/);
});

test('YouTube iframe API failure restores native audio and clears active catalog playback', async () => {
  const source = await readFile(new URL('../src/features/local-music.js', import.meta.url), 'utf8');
  const start = source.indexOf('  async playYouTubeMusicTrack');
  const end = source.indexOf('  async handleYouTubeStateChange', start);
  const method = source.slice(start, end);
  assert.match(method, /catch \(error\) \{\s*host\.hidden = true;\s*if \(audio\) audio\.hidden = false;\s*this\.activeCatalogTrack = null;\s*throw error;/);
});

test('catalog result buttons cannot launch duplicate playback or overlapping saves', async () => {
  const source = await readFile(new URL('../src/features/local-music.js', import.meta.url), 'utf8');
  assert.match(source, /playButton\.disabled = true/);
  assert.match(source, /saveButton\.disabled = true/);
  assert.match(source, /if \(saveButton\.isConnected\) saveButton\.disabled = false/);
});
