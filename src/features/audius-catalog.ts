const API_BASE = 'https://api.audius.co/v1';
const MAX_QUERY_LENGTH = 160;
const MAX_RESULTS = 30;

export interface AudiusTrack {
  id: string;
  title: string;
  artist: string;
  artworkUrl: string;
  duration: number;
  genre: string;
  permalink: string;
  isDownloadable: boolean;
  isStreamable: boolean;
  source: 'Audius';
}
export interface AudiusCatalogOptions {
  fetchImpl?: typeof fetch | null;
  apiBase?: string;
  logger?: { warn?(event: string, context?: Record<string, unknown>): void } | null;
}
interface AudiusRawTrack extends Record<string, unknown> {
  id?: unknown;
  title?: unknown;
  user?: unknown;
  artwork?: unknown;
  duration?: unknown;
  genre?: unknown;
  permalink?: unknown;
  is_downloadable?: unknown;
  is_streamable?: unknown;
}
const cleanText = (value: unknown, max = 240): string => String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max);
const isRecord = (value: unknown): value is Record<string, unknown> => Boolean(value && typeof value === 'object' && !Array.isArray(value));
const safeArtwork = (value: unknown): string => {
  const artwork = isRecord(value)
    ? value['150x150'] || value['480x480'] || value['1000x1000']
    : value;
  try {
    const url = new URL(String(artwork || ''));
    return url.protocol === 'https:' ? url.href : '';
  } catch {
    return '';
  }
};

export class AudiusCatalog {
  declare fetchImpl: typeof fetch;
  declare apiBase: string;
  declare logger: AudiusCatalogOptions['logger'];

  constructor({ fetchImpl = null, apiBase = API_BASE, logger = null }: AudiusCatalogOptions = {}) {
    const selectedFetch = fetchImpl || globalThis.fetch;
    if (typeof selectedFetch !== 'function') throw new TypeError('Fetch API is unavailable.');
    // Native Window.fetch requires its Window receiver; detached calls throw Illegal invocation.
    this.fetchImpl = selectedFetch === globalThis.fetch ? selectedFetch.bind(globalThis) : selectedFetch;
    this.apiBase = String(apiBase).replace(/\/+$/, '');
    this.logger = logger;
  }

  async search(query: string, { limit = 20, offset = 0 }: { limit?: number; offset?: number } = {}): Promise<AudiusTrack[]> {
    const normalized = cleanText(query, MAX_QUERY_LENGTH);
    if (!normalized) return [];
    const safeLimit = Math.max(1, Math.min(MAX_RESULTS, Math.trunc(Number(limit) || 20)));
    const safeOffset = Math.max(0, Math.trunc(Number(offset) || 0));
    const url = new URL(this.apiBase + '/tracks/search');
    url.searchParams.set('query', normalized);
    url.searchParams.set('limit', String(safeLimit));
    url.searchParams.set('offset', String(safeOffset));
    url.searchParams.set('sort_method', 'relevant');

    const response = await this.fetchImpl(url.href, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      credentials: 'omit',
      redirect: 'follow'
    });
    if (!response?.ok) {
      const status = Number(response?.status) || 0;
      this.logger?.warn?.('music.audius.search.http_error', { status });
      throw new Error(status === 429
        ? 'Audius временно ограничил частоту поиска. Попробуйте позже.'
        : 'Музыкальный каталог Audius сейчас недоступен.');
    }
    const payload = await response.json() as { data?: unknown };
    const rows = Array.isArray(payload?.data) ? payload.data : [];
    return rows.map(row => this.normalizeTrack(row)).filter((track): track is AudiusTrack => track !== null);
  }

  normalizeTrack(value: unknown): AudiusTrack | null {
    if (!isRecord(value)) return null;
    const row = value as AudiusRawTrack;
    if (row.id == null || !cleanText(row.title, 180)) return null;
    const user = isRecord(row.user) ? row.user : {};
    const artist = user.name || row.artist || row.artist_name || 'Неизвестный исполнитель';
    return Object.freeze({
      id: String(row.id),
      title: cleanText(row.title, 180),
      artist: cleanText(artist, 120),
      artworkUrl: safeArtwork(row.artwork),
      duration: Math.max(0, Number(row.duration) || 0),
      genre: cleanText(row.genre, 80),
      permalink: typeof row.permalink === 'string' && row.permalink.startsWith('https://') ? row.permalink : '',
      isDownloadable: row.is_downloadable === true,
      isStreamable: row.is_streamable !== false,
      source: 'Audius'
    });
  }

  streamUrl(track: { id: string; isStreamable?: boolean } | null | undefined): string | null {
    if (!track?.id || track.isStreamable === false) return null;
    return this.apiBase + '/tracks/' + encodeURIComponent(String(track.id)) + '/stream';
  }

  downloadUrl(track: { id: string; artist?: string; title?: string } | null | undefined): string | null {
    if (!track?.id) return null;
    const url = new URL(this.apiBase + '/tracks/' + encodeURIComponent(String(track.id)) + '/download');
    const filename = [track.artist, track.title].filter(Boolean).join(' - ')
      .replace(/[\u0000-\u001f\u007f\\/:*?"<>|]+/g, '_').slice(0, 180);
    if (filename) url.searchParams.set('filename', filename);
    return url.href;
  }
}
