# RIM Music — external catalog integration

## Current implementation

The music workspace combines the existing local IndexedDB library, personal Supabase library, radio player, and an external Audius catalog.

Audius search is performed directly from the user's browser against the public read API. Audio playback and downloads also use Audius provider URLs directly: RIM does not proxy or persist those audio bytes. This keeps audio bandwidth and storage out of RIM infrastructure.

## Provider behavior

- Search: GET https://api.audius.co/v1/tracks/search
- Playback: GET /tracks/{track_id}/stream
- Download: GET /tracks/{track_id}/download
- The download action is shown only when Audius metadata explicitly reports is_downloadable: true.
- Tracks reported as non-streamable are not offered for playback.
- The API key/secret is not embedded in browser code. If higher limits are required, configure a provider-supported public application key through a reviewed public configuration mechanism; never ship an API secret to clients.

## User flow

1. Open RIM → Музыка.
2. Enter a track, artist, or album-related search phrase in «Поиск в каталоге Audius».
3. Press «Найти».
4. Press «Слушать» to play the provider's direct stream in the existing player.
5. Press «Скачать» only for tracks marked downloadable by the provider. The browser requests the file directly from Audius; RIM does not receive or store the bytes.

## Limitations

This integration is an Audius catalog adapter, not a universal commercial-music catalog. It does not extract audio from YouTube Music or bypass platform access controls. Search metadata availability does not guarantee a playable stream or downloadable file. Provider CORS, availability, rate limits, track gating, and browser download behavior remain external dependencies.

## Verification

Run:

    npm test -- tests/audius-catalog.test.js
    npm run build:cloudflare

The test suite uses a mocked fetch implementation and does not download real music.
