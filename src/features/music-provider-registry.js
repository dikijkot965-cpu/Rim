import { AudiusCatalog } from './audius-catalog.js';
import { YouTubeMusicCatalog } from './youtube-music-catalog.js';

export class MusicProviderRegistry {
  constructor({ audius = null, youtubeMusic = null, logger = null } = {}) {
    this.audius = audius || new AudiusCatalog({ logger });
    this.youtubeMusic = youtubeMusic || new YouTubeMusicCatalog({ logger });
    this.logger = logger;
  }

  async search(query, { limit = 20, offset = 0, signal } = {}) {
    const jobs = [
      this.audius.search(query, { limit, offset, signal }).then(rows => rows.map(track => ({ ...track, provider: 'audius' })))
    ];
    if (Number(offset) === 0 && this.youtubeMusic) {
      jobs.push(this.youtubeMusic.search(query, { limit, offset, signal })
        .then(rows => rows.map(track => ({ ...track, provider: 'youtube-music' }))));
    }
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

  streamUrl(track) {
    if (track?.provider !== 'audius' && track?.source !== 'Audius') return null;
    return this.audius.streamUrl(track);
  }

  downloadUrl(track) {
    if (track?.provider !== 'audius' && track?.source !== 'Audius') return null;
    return this.audius.downloadUrl(track);
  }
}
