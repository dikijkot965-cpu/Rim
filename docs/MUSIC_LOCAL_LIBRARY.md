# RIM local music library

## Website and PWA

- **Add files** uses the standard file picker and copies selected bytes into IndexedDB. This remains the compatibility path.
- **Connect folder without copying** uses `showDirectoryPicker({ mode: "read" })`. The user chooses a directory and grants read permission. RIM stores the directory and file handles plus metadata in IndexedDB; it does not copy audio bytes.
- **Refresh linked folders** is an explicit user action. RIM rechecks permissions and rescans at most 15,000 entries and 16 directory levels per source. There is no background scan.
- Playback calls `getFile()` at play time and creates a temporary object URL. Revoked or stale handles fail visibly; reconnect the folder to restore access.
- Browser support is capability-detected. If directory handles are unavailable, the standard file picker and copy-based directory fallback remain.

## Native Android APK integration

The repository has no Android/Gradle/Capacitor host project. The Kotlin bridge source is provided for integration by the APK host; it is not represented as a compiled or deployed APK change.

1. Add `native/android/RimMusicBridge.kt` to the Android source set (package `app.rim.music`).
2. Declare `android.permission.READ_MEDIA_AUDIO` for Android 13+ and `android.permission.READ_EXTERNAL_STORAGE` with `android:maxSdkVersion="32"` for Android 12 and earlier.
3. In the trusted RIM WebView host, set `webView.settings.allowContentAccess = true` and inject `RimMusicBridge(activity)` as `RIMNativeMusic`.
4. Expose the JavaScript bridge only on the first-party RIM origin. Never expose it to arbitrary remote pages, untrusted iframes or user-generated HTML; remove it before navigating away from RIM.
5. The client calls `hasAudioPermission()`, `requestAudioPermission()` and `listAudio()`. After the Android permission dialog is accepted, the user taps **Сканировать Android** again.
6. Verify playback of MediaStore `content://` URIs in the host WebView on every supported Android version. If HTMLAudio cannot play them, add a narrowly scoped native content-URI stream endpoint; do not convert whole tracks to base64.

Do not request `MANAGE_EXTERNAL_STORAGE`: MediaStore plus READ_MEDIA_AUDIO is the narrower Android permission model.

## Privacy and acceptance

Local handles and content URIs remain on-device and are never uploaded automatically. Cloud tracks continue to use authenticated Supabase Storage downloads. Test website file import, PWA folder linking/reload/revocation/nested folders, Android permission grant/revocation, multi-folder MediaStore enumeration, content-URI playback and bridge origin isolation.
