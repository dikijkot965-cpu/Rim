# RIM 4.1.8 — Iteration 243

## Local music library: website, PWA and Android bridge

- Added user-selected directory linking through the File System Access API. RIM persists directory and file handles in IndexedDB and stores track metadata without copying the audio bytes.
- Added explicit refresh of linked folders with permission checks, a 15,000-entry scan bound and a 16-level recursion bound.
- Playback reads the original file through its stored handle and creates a temporary object URL. Revoked or stale handles fail with a reconnect instruction.
- Added Android MediaStore bridge source and JavaScript integration for audio metadata and content URI playback, protected by Android audio-read permission.
- Kept ordinary file selection and legacy directory import as explicit copy-to-IndexedDB fallbacks.
- Local folder and MediaStore tracks are not uploaded to Supabase. Existing authenticated cloud playback remains unchanged.

## Platform boundary

The repository has no Android/Gradle/Capacitor host project. The Kotlin bridge source and host integration instructions are included, but the bridge has not been compiled, registered into an APK, or tested on a physical Android device.

## Validation

- Regression contracts added to the existing local music test file.
- GitHub Actions, browser/PWA runtime acceptance, Android compilation and physical-device acceptance are pending.
- No production SQL migration, Supabase policy, Edge Function, secret or user data was changed.
