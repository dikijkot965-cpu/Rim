const DEFAULT_ENDPOINT = '/api/music';
const MAX_QUERY_LENGTH = 160;
const MAX_RESULTS = 50;

export interface YouTubeMusicTrack {
  id: string;
  providerId: string;
  title: string;
  artist: string;
  artworkUrl: string;
  duration: number;
  kind: 'song' | 'video';
  permalink: string;
  isStreamable: false;
  isDownloadable: false;
  source: 'YouTube Music';
}
export interface YouTubeMusicCatalogOptions {
  fetchImpl?: typeof fetch | null;
  endpoint?: string | null;
  logger?: { warn?(event: string, context?: Record<string, unknown>): void } | null;
}
const isRecord = (value: unknown): value is Record<string, unknown> => Boolean(value && typeof value === 'object' && !Array.isArray(value));
const cleanText = (value: unknown, max = 180): string => String(value ?? '')
  .replace(/[\u0000-\u001f\u007f]/g, ' ')
  .replace(/\s+/g, ' ')
  .trim()
  .slice(0, max);

const safeHttpsUrl = (value: unknown): string => {
  try {
    const url = new URL(String(value ?? ''));
    return url.protocol === 'https:' ? url.href : '';
  } catch {
    return '';
  }
};

const safeYouTubePage = (value: unknown, videoId: string): string => {
  try {
    const url = new URL(String(value ?? ''));
    if (url.protocol !== 'https:' || !['music.youtube.com', 'www.youtube.com'].includes(url.hostname)) return '';
    if (url.pathname !== '/watch' || url.searchParams.get('v') !== videoId) return '';
    return url.href;
  } catch {
    return '';
  }
};

export class YouTubeMusicCatalog {
  declare fetchImpl: typeof fetch;
  declare enabled: boolean;
  declare endpoint: string;
  declare logger: YouTubeMusicCatalogOptions['logger'];

  constructor({ fetchImpl = null, endpoint = null, logger = null }: YouTubeMusicCatalogOptions = {}) {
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

  async search(query: string, { limit = 20, offset = 0, signal }: { limit?: number; offset?: number; signal?: AbortSignal } = {}): Promise<YouTubeMusicTrack[]> {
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
    const payload = await response.json() as { tracks?: unknown };
    const rows = Array.isArray(payload?.tracks) ? payload.tracks : [];
    return rows.slice(0, safeLimit).map(row => this.normalizeTrack(row)).filter((track): track is YouTubeMusicTrack => track !== null);
  }

  normalizeTrack(value: unknown): YouTubeMusicTrack | null {
    if (!isRecord(value)) return null;
    const row = value;
    const videoId = cleanText(row.videoId || row.video_id || row.id, 32);
    const title = cleanText(row.title);
    if (!videoId || !title || !/^[a-zA-Z0-9_-]{6,32}$/.test(videoId)) return null;
    const artists = Array.isArray(row.artists)
      ? row.artists.map(item => cleanText(typeof item === 'string' ? item : isRecord(item) ? item.name : '', 80)).filter(Boolean)
      : [];
    const artist = cleanText(row.artist || artists.join(', ') || 'Неизвестный исполнитель', 120);
    const permalink = safeYouTubePage(row.url, videoId) || 'https://music.youtube.com/watch?v=' + encodeURIComponent(videoId);
    const thumbnails = Array.isArray(row.thumbnails) ? row.thumbnails : [];
    const lastThumbnail = thumbnails.at(-1);
    const thumbnailUrl = isRecord(lastThumbnail) ? lastThumbnail.url : '';
    const artworkUrl = safeHttpsUrl(row.artworkUrl || row.thumbnail || thumbnailUrl);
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
