import { AudiusCatalog } from "./audius-catalog.js";
import { YouTubeMusicCatalog } from "./youtube-music-catalog.js";
import { MusicBrainzMetadataCatalog } from "./musicbrainz-metadata-catalog.js";
class MusicProviderRegistry {
  constructor({ audius = null, youtubeMusic = null, musicBrainz = null, logger = null } = {}) {
    this.audius = audius || new AudiusCatalog({ logger });
    this.youtubeMusic = youtubeMusic || new YouTubeMusicCatalog({ logger });
    this.musicBrainz = musicBrainz || new MusicBrainzMetadataCatalog({ logger });
    this.logger = logger;
  }
  async search(query, { limit = 20, offset = 0, signal } = {}) {
    const jobs = [];
    if (Number(offset) === 0 && this.youtubeMusic) {
      jobs.push(this.youtubeMusic.search(query, { limit: Math.min(50, limit), offset, signal }).then((rows) => rows.map((track) => ({ ...track, provider: "youtube-music" }))));
    }
    const settled = await Promise.allSettled(jobs);
    const tracks = [];
    const failures = [];
    for (const result of settled) {
      if (result.status === "fulfilled") tracks.push(...result.value);
      else {
        failures.push(result.reason);
        const reason = result.reason;
        this.logger?.warn?.("music.provider.search.failed", {
          message: reason?.message ? String(reason.message) : String(result.reason)
        });
      }
    }
    if (!tracks.length && failures.length) {
      const first = failures[0];
      const error = first instanceof Error ? first : new Error("\u041C\u0443\u0437\u044B\u043A\u0430\u043B\u044C\u043D\u044B\u0435 \u043A\u0430\u0442\u0430\u043B\u043E\u0433\u0438 \u043D\u0435\u0434\u043E\u0441\u0442\u0443\u043F\u043D\u044B.");
      error.providerFailures = failures.length;
      throw error;
    }
    const seen = /* @__PURE__ */ new Set();
    return tracks.filter((track) => {
      const key = String(track.provider) + ":" + String(track.id);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }
  async lookupMetadata(track, { signal } = {}) {
    if (!track?.title || !this.musicBrainz) return null;
    const query = [track.title, track.artist].filter(Boolean).join(" ");
    const recordings = await this.musicBrainz.search(query, { limit: 5, signal });
    return this.musicBrainz.bestMatch(track, recordings);
  }
  streamUrl(track) {
    if (track?.provider !== "audius" && track?.source !== "Audius") return null;
    return track ? this.audius.streamUrl(track) : null;
  }
  downloadUrl(track) {
    if (track?.provider !== "audius" && track?.source !== "Audius") return null;
    return track ? this.audius.downloadUrl(track) : null;
  }
}
export {
  MusicProviderRegistry
};
