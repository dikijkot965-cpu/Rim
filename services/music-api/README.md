# RIM Music API sidecar

This is an optional Python service for the RIM music workspace. It is intentionally separate from the static Cloudflare Pages/Workers browser build: Cloudflare's JavaScript Worker runtime cannot execute Python packages or a system FFmpeg binary.

## Included integrations

- **ytmusicapi** — YouTube Music song search and metadata only. Results link to YouTube Music.
- **yt-dlp** — metadata inspection for HTTPS YouTube URLs only. The API does not expose media formats, signed media URLs, cookies, or download endpoints.
- **ffmpeg** — optional conversion of audio files explicitly uploaded by the user. Conversion is disabled by default.
- **MusicBrainz** — recording metadata lookup with a serialized request queue and a minimum 1.05-second interval.

The service does not extract YouTube audio streams or download third-party music. It does not bypass DRM, login, subscriptions, paywalls, or provider restrictions.

## Run in a container

```sh
docker build -t rim-music-api services/music-api
docker run --rm -p 8080:8080 \
  -e RIM_MUSIC_ALLOWED_ORIGINS=https://YOUR-RIM-DOMAIN \
  -e MUSICBRAINZ_USER_AGENT="RIM-Music/1.0 (https://YOUR-RIM-DOMAIN)" \
  rim-music-api
```

Set `RIM_MUSIC_ENABLE_CONVERSION=true` only when conversion is needed. The endpoint accepts at most 25 MiB per upload, uses fixed FFmpeg arguments (no shell), has a 60-second timeout, and keeps the converted output in memory only.

## Browser configuration

Before enabling the YouTube Music adapter in the RIM page, configure:

```js
globalThis.RIM_MUSIC_CONFIG = {
  youtubeMusicApiBase: 'https://YOUR-MUSIC-API-DOMAIN'
};
```

The browser calls `GET /v1/search?query=...`. The response shape is `{ "tracks": [{ "videoId", "title", "artists", "durationSeconds", "kind", "thumbnails", "url" }] }`. Results include song matches and video versions, then play through YouTube's official embedded player. RIM stores the catalogue reference and playback statistics, not a copied YouTube audio file.

To activate the provider, set `globalThis.RIM_MUSIC_CONFIG.youtubeMusicApiBase` to the HTTPS origin of this service in the app's runtime configuration. The client deliberately leaves the provider disabled when this value is absent and shows a setup status instead of pretending that YouTube Music search is available.

The sidecar is not deployed by the current RIM Cloudflare Pages workflow. A production rollout needs a separately hosted container, HTTPS, an explicit origin allowlist, monitoring, and a reverse-proxy/API-auth decision. Do not put provider credentials or service secrets in browser JavaScript. Until that deployment and runtime setting exist, YouTube Music catalogue search inside RIM remains unavailable; the client opens the user's query in the official YouTube Music website as a fallback. Audius is not used as a substitute search catalogue. YouTube Music audio-file downloads are not provided: playback uses the official embedded player, and offline downloads remain within YouTube Music's own supported offline feature.

## Updates and operations

Rebuild the container regularly to pick up compatible `yt-dlp` and `ytmusicapi` updates, run dependency/security checks, and deploy only after smoke tests. Apply a per-IP edge rate limit as well as the in-process 30-request/minute guard; in-process limits reset on restart and are not shared across replicas. MusicBrainz calls are serialized to stay below its public API request rate.
