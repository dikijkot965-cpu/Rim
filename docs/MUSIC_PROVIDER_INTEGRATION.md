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
