import { AudiusCatalog } from './audius-catalog.js';
import { YouTubeMusicCatalog } from './youtube-music-catalog.js';
import { MusicBrainzMetadataCatalog } from './musicbrainz-metadata-catalog.js';

export interface MusicTrack {
  id: string;
  title?: string;
  artist?: string;
  provider?: string;
  source?: string;
  isStreamable?: boolean;
  [key: string]: unknown;
}
export interface MusicSearchOptions {
  limit?: number;
  offset?: number;
  signal?: AbortSignal;
}
export interface MusicSearchCatalog {
  search(query: string, options?: MusicSearchOptions): Promise<MusicTrack[]>;
}
export interface AudiusMusicCatalog {
  streamUrl(track: MusicTrack): string | null;
  downloadUrl(track: MusicTrack): string | null;
}
export interface MusicMetadataCandidate {
  id: string;
  title?: string;
  artist?: string;
  score?: number;
  [key: string]: unknown;
}
export interface MusicMetadataCatalog extends MusicSearchCatalog {
  bestMatch(track: { title?: string; artist?: string }, recordings: MusicMetadataCandidate[]): MusicTrack | null;
}
export interface MusicProviderLogger {
  warn?(event: string, context?: Record<string, unknown>): void;
}
export interface MusicProviderRegistryOptions {
  audius?: AudiusMusicCatalog | null;
  youtubeMusic?: MusicSearchCatalog | null;
  musicBrainz?: MusicMetadataCatalog | null;
  logger?: MusicProviderLogger | null;
}

export class MusicProviderRegistry {
  declare audius: AudiusMusicCatalog;
  declare youtubeMusic: MusicSearchCatalog | null;
  declare musicBrainz: MusicMetadataCatalog | null;
  declare logger: MusicProviderLogger | null;

  constructor({ audius = null, youtubeMusic = null, musicBrainz = null, logger = null }: MusicProviderRegistryOptions = {}) {
    this.audius = (audius || new AudiusCatalog({ logger })) as unknown as AudiusMusicCatalog;
    this.youtubeMusic = (youtubeMusic || new YouTubeMusicCatalog({ logger })) as unknown as MusicSearchCatalog;
    this.musicBrainz = (musicBrainz || new MusicBrainzMetadataCatalog({ logger })) as unknown as MusicMetadataCatalog;
    this.logger = logger;
  }

  async search(query: string, { limit = 20, offset = 0, signal }: MusicSearchOptions = {}): Promise<MusicTrack[]> {
    const jobs: Promise<MusicTrack[]>[] = [];
    if (Number(offset) === 0 && this.youtubeMusic) {
      jobs.push(this.youtubeMusic.search(query, { limit: Math.min(50, limit), offset, signal })
        .then(rows => rows.map(track => ({ ...track, provider: 'youtube-music' }))));
    }
    const settled = await Promise.allSettled(jobs);
    const tracks: MusicTrack[] = [];
    const failures: unknown[] = [];
    for (const result of settled) {
      if (result.status === 'fulfilled') tracks.push(...result.value);
      else {
        failures.push(result.reason);
        const reason = result.reason as { message?: unknown } | null;
        this.logger?.warn?.('music.provider.search.failed', {
          message: reason?.message ? String(reason.message) : String(result.reason)
        });
      }
    }
    if (!tracks.length && failures.length) {
      const first = failures[0];
      const error = first instanceof Error ? first : new Error('Музыкальные каталоги недоступны.');
      (error as Error & { providerFailures?: number }).providerFailures = failures.length;
      throw error;
    }
    const seen = new Set<string>();
    return tracks.filter(track => {
      const key = String(track.provider) + ':' + String(track.id);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }

  async lookupMetadata(track: MusicTrack | null | undefined, { signal }: Pick<MusicSearchOptions, 'signal'> = {}): Promise<MusicTrack | null> {
    if (!track?.title || !this.musicBrainz) return null;
    const query = [track.title, track.artist].filter(Boolean).join(' ');
    const recordings = await this.musicBrainz.search(query, { limit: 5, signal });
    return this.musicBrainz.bestMatch(track, recordings);
  }

  streamUrl(track: MusicTrack | null | undefined): string | null {
    if (track?.provider !== 'audius' && track?.source !== 'Audius') return null;
    return track ? this.audius.streamUrl(track) : null;
  }

  downloadUrl(track: MusicTrack | null | undefined): string | null {
    if (track?.provider !== 'audius' && track?.source !== 'Audius') return null;
    return track ? this.audius.downloadUrl(track) : null;
  }
}
