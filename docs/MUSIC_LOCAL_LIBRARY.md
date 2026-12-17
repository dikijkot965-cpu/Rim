# RIM local music library

## Website and PWA

- **Add files** uses the standard file picker and copies selected bytes into IndexedDB. This remains the compatibility path.
- **Connect folder without copying** uses `showDirectoryPicker({ mode: "read" })`. The user chooses a directory and grants read permission. RIM stores directory/file handles plus metadata in IndexedDB; it does not copy audio bytes.
- **Refresh linked folders** is an explicit user action. RIM rechecks permissions and rescans at most 15,000 entries and 16 directory levels per source. There is no background scan.
- Playback calls `getFile()` at play time and creates a temporary object URL. Revoked or stale handles fail visibly; reconnect the folder to restore access.
- Browser support is capability-detected. If directory handles are unavailable, the standard file picker and copy-based directory fallback remain.

## Native Android APK

A standalone Android host now lives in `native/android`. It loads the HTTPS RIM deployment configured by `RIM_BASE_URL` and provides Android MediaStore access.

- Android 13+: `READ_MEDIA_AUDIO`; Android 8–12: `READ_EXTERNAL_STORAGE`. Permission is requested only after the user taps **Сканировать Android**.
- The bridge uses AndroidX `WebMessageListener`, restricted to the configured HTTPS origin and main frame. It does not use `addJavascriptInterface`.
- The WebView blocks cleartext traffic, mixed content, local file access and SSL-error bypasses. External HTTPS navigation opens outside the app WebView so the app's content-URI access is not exposed to arbitrary websites.
- The MediaStore catalog is metadata plus `content://media/...` references. Audio bytes remain in Android shared storage and are read at playback time; RIM does not upload them.
- To keep the UI bounded, the bridge returns at most 50,000 rows and explicitly marks a larger library as truncated.
- `allowContentAccess` is enabled only in the first-party app WebView because HTML audio must resolve the MediaStore content URI.

### Build

From `native/android` with JDK 17 and Android SDK 35 installed:

```sh
gradle --no-daemon :app:assembleDebug
```

Optionally override the hosted RIM URL:

```sh
gradle --no-daemon :app:assembleDebug -PRIM_BASE_URL=https://your-trusted-rim-host.example/
```

GitHub Actions workflow `.github/workflows/rim-android-apk.yml` builds `app-debug.apk`, installs and launches it on an Android 15 emulator, checks for a fatal runtime exception, and publishes artifact `rim-android-debug-apk` for 14 days. The current successful APK build is run [50130840107](https://github.com/dikijkot965-cpu/Rim/actions/runs/50130840107). This is an unsigned debug APK, not a Play Store release. Release signing, auth/OAuth callback validation and physical-device acceptance are still required.

## Privacy and acceptance

Local handles and content URIs remain on-device and are never uploaded automatically. Cloud tracks continue to use authenticated Supabase Storage downloads. Test website file import, PWA folder linking/reload/revocation/nested folders, Android permission grant/revocation, MediaStore enumeration, content-URI playback and seeking, external navigation isolation and WebMessage origin isolation.

Do not request `MANAGE_EXTERNAL_STORAGE`: MediaStore plus the narrow audio permission is the appropriate access model.
