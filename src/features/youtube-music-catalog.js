const DEFAULT_ENDPOINT = '/api/music';
const MAX_QUERY_LENGTH = 160;
const MAX_RESULTS = 50;

const cleanText = (value, max = 180) => String(value ?? '')
  .replace(/[\u0000-\u001f\u007f]/g, ' ')
  .replace(/\s+/g, ' ')
  .trim()
  .slice(0, max);

const safeHttpsUrl = value => {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' ? url.href : '';
  } catch {
    return '';
  }
};

const safeYouTubePage = (value, videoId) => {
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || !['music.youtube.com', 'www.youtube.com'].includes(url.hostname)) return '';
    if (url.pathname !== '/watch' || url.searchParams.get('v') !== videoId) return '';
    return url.href;
  } catch {
    return '';
  }
};

export class YouTubeMusicCatalog {
  constructor({ fetchImpl = null, endpoint = null, logger = null } = {}) {
    const selectedFetch = fetchImpl || globalThis.fetch;
    if (typeof selectedFetch !== 'function') throw new TypeError('Fetch API is unavailable.');
    this.fetchImpl = selectedFetch === globalThis.fetch ? selectedFetch.bind(globalThis) : selectedFetch;
    const configured = endpoint || globalThis.RIM_MUSIC_CONFIG?.youtubeMusicApiBase || null;
    this.enabled = Boolean(configured);
    const base = new URL(String(configured || DEFAULT_ENDPOINT), globalThis.location?.origin || 'https://rim.invalid');
    if (base.protocol !== 'https:' && base.hostname !== 'localhost' && base.hostname !== '127.0.0.1') {
      throw new TypeError('Music API endpoint must use HTTPS.');
    }
    this.endpoint = base.href.replace(/\/+$/, '');
    this.logger = logger;
  }

  async search(query, { limit = 20, offset = 0, signal } = {}) {
    const normalized = cleanText(query, MAX_QUERY_LENGTH);
    if (!this.enabled || !normalized || Number(offset) > 0) return [];
    const safeLimit = Math.max(1, Math.min(MAX_RESULTS, Math.trunc(Number(limit) || 20)));
    const url = new URL(this.endpoint + '/v1/search');
    url.searchParams.set('query', normalized);
    url.searchParams.set('limit', String(safeLimit));
    const response = await this.fetchImpl(url.href, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      credentials: 'omit',
      redirect: 'follow',
      signal
    });
    if (!response?.ok) {
      const status = Number(response?.status) || 0;
      this.logger?.warn?.('music.youtube_music.search.http_error', { status });
      throw new Error(status === 429
        ? 'YouTube Music временно ограничил поиск. Попробуйте позже.'
        : 'Сервис поиска YouTube Music сейчас недоступен.');
    }
    const payload = await response.json();
    const rows = Array.isArray(payload?.tracks) ? payload.tracks : [];
    return rows.slice(0, safeLimit).map(row => this.normalizeTrack(row)).filter(Boolean);
  }

  normalizeTrack(row) {
    const videoId = cleanText(row?.videoId || row?.video_id || row?.id, 32);
    const title = cleanText(row?.title);
    if (!videoId || !title || !/^[a-zA-Z0-9_-]{6,32}$/.test(videoId)) return null;
    const artists = Array.isArray(row.artists)
      ? row.artists.map(item => cleanText(typeof item === 'string' ? item : item?.name, 80)).filter(Boolean)
      : [];
    const artist = cleanText(row.artist || artists.join(', ') || 'Неизвестный исполнитель', 120);
    const permalink = safeYouTubePage(row.url, videoId) || 'https://music.youtube.com/watch?v=' + encodeURIComponent(videoId);
    const thumbnails = Array.isArray(row.thumbnails) ? row.thumbnails : [];
    const artworkUrl = safeHttpsUrl(row.artworkUrl || row.thumbnail || thumbnails.at(-1)?.url);
    return Object.freeze({
      id: 'ytm:' + videoId,
      providerId: videoId,
      title,
      artist,
      artworkUrl,
      duration: Math.max(0, Number(row.durationSeconds ?? row.duration) || 0),
      kind: row.kind === 'video' || row.resultType === 'video' ? 'video' : 'song',
      permalink,
      isStreamable: false,
      isDownloadable: false,
      source: 'YouTube Music'
    });
  }
}
