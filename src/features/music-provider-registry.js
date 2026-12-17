import { AudiusCatalog } from './audius-catalog.js';
import { YouTubeMusicCatalog } from './youtube-music-catalog.js';
import { MusicBrainzMetadataCatalog } from './musicbrainz-metadata-catalog.js';

export class MusicProviderRegistry {
  constructor({ audius = null, youtubeMusic = null, musicBrainz = null, logger = null } = {}) {
    this.audius = audius || new AudiusCatalog({ logger });
    this.youtubeMusic = youtubeMusic || new YouTubeMusicCatalog({ logger });
    this.musicBrainz = musicBrainz || new MusicBrainzMetadataCatalog({ logger });
    this.logger = logger;
  }

  async search(query, { limit = 20, offset = 0, signal } = {}) {
    const jobs = [];
    if (Number(offset) === 0 && this.youtubeMusic) jobs.push(this.youtubeMusic.search(query, { limit: Math.min(50, limit), offset, signal }).then(rows => rows.map(track => ({ ...track, provider: 'youtube-music' }))));
    jobs.push(this.audius.search(query, { limit: Math.min(30, limit), offset, signal }).then(rows => rows.map(track => ({ ...track, provider: 'audius' }))));
    const settled = await Promise.allSettled(jobs);
    const tracks = [];
    const failures = [];
    for (const result of settled) {
      if (result.status === 'fulfilled') tracks.push(...result.value);
      else {
        failures.push(result.reason);
        this.logger?.warn?.('music.provider.search.failed', { message: result.reason?.message || String(result.reason) });
      }
    }
    if (!tracks.length && failures.length) {
      const error = failures[0] instanceof Error ? failures[0] : new Error('Музыкальные каталоги недоступны.');
      error.providerFailures = failures.length;
      throw error;
    }
    const seen = new Set();
    return tracks.filter(track => {
      const key = track.provider + ':' + track.id;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }

  async lookupMetadata(track, { signal } = {}) {
    if (!track?.title || !this.musicBrainz) return null;
    const query = [track.title, track.artist].filter(Boolean).join(' ');
    const recordings = await this.musicBrainz.search(query, { limit: 5, signal });
    return this.musicBrainz.bestMatch(track, recordings);
  }

  streamUrl(track) {
    if (track?.provider !== 'audius' && track?.source !== 'Audius') return null;
    return this.audius.streamUrl(track);
  }

  downloadUrl(track) {
    if (track?.provider !== 'audius' && track?.source !== 'Audius') return null;
    return this.audius.downloadUrl(track);
  }
}
