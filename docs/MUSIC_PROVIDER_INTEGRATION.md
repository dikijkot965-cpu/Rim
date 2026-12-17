# RIM Music workspace and provider boundaries

## Current catalog

The web music catalog uses the Audius public catalog API through `src/features/audius-catalog.js`. Playback and downloads are direct provider requests. The download control is shown for every catalog result. RIM does not perform a separate per-track approval or rights-review step. A click requests the provider's public track download endpoint directly; whether a file is actually returned is determined by the provider's response. RIM does not bypass DRM, authentication, payment gates, or provider-side technical restrictions.

## ViMusic and InnerTune

ViMusic and InnerTune are standalone Android applications, not embeddable JavaScript libraries or stable catalog SDKs. Their APKs and application internals are not copied into RIM. RIM's browser/PWA runtime cannot embed their Android app runtime. They may be evaluated separately as user-installed companion apps, but RIM's in-app catalog remains provider-adapter based.

## Navigation

The Music workspace exposes two bottom sections: Player and Radio. Search/catalog, local files and playlists belong to Player; live stations belong to Radio. Listening statistics are collapsed by default to reduce visual density.

## Fetch receiver compatibility

Native browser `fetch` must be invoked with its owning `Window` receiver. The Audius adapter binds the global implementation when selected by default, while preserving injected test/custom fetch implementations.

## Verification

Run `node --test tests/audius-catalog.test.js`, then `npm run check`, `npm run check:syntax`, and `npm run build:cloudflare`.


## Multi-provider catalog and Python sidecar

The browser catalog is routed through `MusicProviderRegistry`:

- **Audius** remains the directly playable provider and supplies its public stream/download endpoints.
- **YouTube Music** is an optional metadata/search provider. The browser adapter is enabled only when `globalThis.RIM_MUSIC_CONFIG.youtubeMusicApiBase` is configured. Its cards open the official YouTube Music page; they are not represented as playable or downloadable RIM tracks.
- **MusicBrainz** is exposed by the optional Python sidecar for recording metadata normalization. Requests are serialized with a minimum 1.05-second interval.
- **yt-dlp** is included only for metadata inspection of HTTPS YouTube URLs. The service deliberately does not return media formats, signed stream URLs, cookies, or download endpoints.
- **FFmpeg** conversion is opt-in and accepts only a user-uploaded audio file (25 MiB input cap, fixed arguments, no shell, 60-second timeout). It is disabled by default.

The Python sidecar lives in `services/music-api/` and is not part of the static Cloudflare deployment. Deploy it as a separately managed HTTPS container, set the exact RIM origin allowlist, and then inject the public API base into the page configuration. Do not put private service credentials in browser code. The optional sidecar must not be described as production-enabled until it has been deployed and its live health/search endpoints have been tested.

The weekly `music-api-check` workflow installs the newest compatible `yt-dlp` and `ytmusicapi` versions allowed by the declared ranges, compiles the service, and builds its container. Container rebuilds therefore resolve current compatible versions; a successful scheduled check does not itself deploy a new container.

### Operational boundaries

- Audius download buttons are offered for every Audius result; the provider response determines whether bytes are actually returned.
- YouTube Music metadata cards link to the official source. RIM does not extract YouTube audio, bypass DRM, login, subscriptions, paywalls, or provider restrictions.
- Never expose yt-dlp's internal `formats`, `url`, `http_headers`, or cookies in API responses.
- The in-process per-IP limiter is bounded to 5,000 active source keys and fails closed when all slots are occupied; it is a safety floor, not a distributed quota. Put a shared edge/API-gateway limiter in front of every public deployment and size it for multiple workers.


The player exposes an explicit `⇄ MP3` action for local files only when `mediaConversionEnabled: true` and a conversion API base are configured. Pressing it sends that one selected file to the sidecar, receives an MP3, and stores the converted copy in IndexedDB. The original remains unchanged; the converted copy is not automatically uploaded to cloud storage. The server must separately have `RIM_MUSIC_ENABLE_CONVERSION=true`.
