# RIM Music workspace and provider boundaries

## Current catalog

The web music catalog uses the Audius public catalog API through `src/features/audius-catalog.js`. Playback and downloads are direct provider requests. The download control is shown only when the provider marks a track as downloadable; this is a provider capability signal, not a blanket license assertion. Users must follow provider terms and recording rights.

## ViMusic and InnerTune

ViMusic and InnerTune are standalone Android applications, not embeddable JavaScript libraries or stable catalog SDKs. Their APKs and application internals are not copied into RIM. RIM's browser/PWA runtime cannot embed their Android app runtime. They may be evaluated separately as user-installed companion apps, but RIM's in-app catalog remains provider-adapter based.

## Navigation

The Music workspace exposes two bottom sections: Player and Radio. Search/catalog, local files and playlists belong to Player; live stations belong to Radio. Listening statistics are collapsed by default to reduce visual density.

## Fetch receiver compatibility

Native browser `fetch` must be invoked with its owning `Window` receiver. The Audius adapter binds the global implementation when selected by default, while preserving injected test/custom fetch implementations.

## Verification

Run `node --test tests/audius-catalog.test.js`, then `npm run check`, `npm run check:syntax`, and `npm run build:cloudflare`.
