export interface MusicBrainzRecording {
  id: string;
  title: string;
  artist: string;
  lengthMs: number;
  firstReleaseDate: string;
  score: number;
  source: 'MusicBrainz';
  matchConfidence?: number;
}
export interface MusicBrainzCatalogOptions {
  fetchImpl?: typeof fetch | null;
  endpoint?: string | null;
  logger?: { warn?(event: string, context?: Record<string, unknown>): void } | null;
}
const cleanText = (value: unknown, max = 180): string => String(value ?? '')
  .replace(/[\u0000-\u001f\u007f]/g, ' ')
  .replace(/\s+/g, ' ')
  .trim()
  .slice(0, max);

const normalize = (value: unknown): string => cleanText(value, 180)
  .normalize('NFKD')
  .replace(/[\u0300-\u036f]/g, '')
  .toLocaleLowerCase()
  .replace(/[^\p{L}\p{N}]+/gu, ' ')
  .trim();

const isRecord = (value: unknown): value is Record<string, unknown> => Boolean(value && typeof value === 'object' && !Array.isArray(value));

export class MusicBrainzMetadataCatalog {
  declare fetchImpl: typeof fetch;
  declare enabled: boolean;
  declare endpoint: string;
  declare logger: MusicBrainzCatalogOptions['logger'];

  constructor({ fetchImpl = null, endpoint = null, logger = null }: MusicBrainzCatalogOptions = {}) {
    const selectedFetch = fetchImpl || globalThis.fetch;
    if (typeof selectedFetch !== 'function') throw new TypeError('Fetch API is unavailable.');
    this.fetchImpl = selectedFetch === globalThis.fetch ? selectedFetch.bind(globalThis) : selectedFetch;
    const configured = endpoint || globalThis.RIM_MUSIC_CONFIG?.musicBrainzApiBase || globalThis.RIM_MUSIC_CONFIG?.youtubeMusicApiBase || null;
    this.enabled = Boolean(configured);
    const base = new URL(String(configured || '/api/music'), globalThis.location?.origin || 'https://rim.invalid');
    if (base.protocol !== 'https:' && base.hostname !== 'localhost' && base.hostname !== '127.0.0.1') {
      throw new TypeError('Music metadata API endpoint must use HTTPS.');
    }
    this.endpoint = base.href.replace(/\/+$/, '');
    this.logger = logger;
  }

  async search(query: string, { limit = 5, signal }: { limit?: number; signal?: AbortSignal } = {}): Promise<MusicBrainzRecording[]> {
    const normalized = cleanText(query, 160);
    if (!this.enabled || !normalized) return [];
    const url = new URL(this.endpoint + '/v1/metadata');
    url.searchParams.set('query', normalized);
    url.searchParams.set('limit', String(Math.max(1, Math.min(10, Math.trunc(Number(limit) || 5)))));
    const response = await this.fetchImpl(url.href, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      credentials: 'omit',
      redirect: 'follow',
      signal
    });
    if (!response?.ok) {
      const status = Number(response?.status) || 0;
      this.logger?.warn?.('music.musicbrainz.search.http_error', { status });
      throw new Error(status === 429
        ? 'MusicBrainz временно ограничил запросы. Попробуйте позже.'
        : 'Сервис музыкальных метаданных сейчас недоступен.');
    }
    const payload = await response.json() as { recordings?: unknown };
    return (Array.isArray(payload?.recordings) ? payload.recordings : [])
      .map(row => this.normalizeRecording(row))
      .filter((recording): recording is MusicBrainzRecording => recording !== null);
  }

  normalizeRecording(value: unknown): MusicBrainzRecording | null {
    if (!isRecord(value)) return null;
    const row = value;
    const title = cleanText(row.title);
    if (!title) return null;
    const date = String(row.firstReleaseDate || '');
    return Object.freeze({
      id: cleanText(row.id, 64),
      title,
      artist: cleanText(row.artist || 'Неизвестный исполнитель', 160),
      lengthMs: Math.max(0, Number(row.lengthMs) || 0),
      firstReleaseDate: /^\d{4}(?:-\d{2}(?:-\d{2})?)?$/.test(date) ? date : '',
      score: Math.max(0, Math.min(100, Number(row.score) || 0)),
      source: 'MusicBrainz'
    });
  }

  bestMatch(
    track: { title?: string; artist?: string } | null | undefined,
    recordings: MusicBrainzRecording[] = []
  ): (MusicBrainzRecording & { matchConfidence: number }) | null {
    const title = normalize(track?.title);
    const artist = normalize(track?.artist);
    if (!title) return null;
    let best: MusicBrainzRecording | null = null;
    let bestScore = 0;
    for (const recording of recordings) {
      const candidateTitle = normalize(recording?.title);
      if (!candidateTitle) continue;
      if (candidateTitle !== title) continue;
      let score = 0.75;
      if (artist && normalize(recording?.artist) === artist) score += 0.2;
      if (Number(recording?.score) > 0) score += Math.min(0.05, Number(recording.score) / 2000);
      if (score > bestScore) {
        best = recording;
        bestScore = score;
      }
    }
    const minimumConfidence = artist ? 0.9 : 0.75;
    return best && bestScore >= minimumConfidence
      ? Object.freeze({ ...best, matchConfidence: Math.min(1, bestScore) })
      : null;
  }
}
