## Исправление публикации интерфейса и ID публичного профиля

- Устранена причина, по которой исходные изменения не отражались в приложении: добавлен отдельный release-триггер для пересборки и публикации браузерного bundle после прохождения проверок.
- Публичный профиль получил действие копирования полного ID пользователя.
- Добавлена регрессионная проверка копирования ID профиля.
- Обновлены версии CSS и JS cache-busting.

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
- GitHub Actions build/verification run 50127813640 passed: 1,773/1,773 unit/regression tests and 6/6 required E2E tests. Project/syntax checks and Cloudflare bundle build passed.
- Platform hardening run 50127718236 passed. Pages deployment run 50127810338 succeeded.
- Browser-specific folder-picker acceptance, Android host compilation and physical-device acceptance remain outstanding.
- No production SQL migration, Supabase policy, Edge Function, secret or user data was changed.


## Native Android host follow-up

- Added an Android Gradle application (`app.rim.android`) and an origin-scoped MediaStore WebMessage bridge.
- Added an APK workflow that publishes an unsigned debug APK artifact.
- The first APK attempt exposed a Kotlin DSL import issue; the next attempt hit Maven Central HTTP 429. Both issues were addressed with an explicit URI import and Google-hosted Maven Central mirror.
- APK build run 50130840107 succeeded and published `rim-android-debug-apk` (1,224,533 bytes).
- Web verification run 50130840157, platform hardening run 50130840327 and Pages deployment run 50130838141 succeeded on commit `8f1be2c7e962894f3614e9016d49833d67706aa9`.
- Android 15 emulator install/launch smoke validation has been added to the next APK workflow. Physical-device playback and release signing remain pending.

## Telegram-inspired chat interface and New Year season

- Removed the obsolete pin shortcut from the entire direct-message header, including legacy runtime variants.
- Rebuilt public user profiles as full-screen vertical pages with a Telegram-inspired identity cover, avatar and identity block, profile information rows, biography, copy-username action and direct interaction controls.
- Separated the disabled call placeholder into its own bordered action group, distinct from conversation search and overflow.
- Fixed same-conversation reopening by invalidating navigation on Back, releasing the previous timeline subscription, binding message loads to the selected conversation ID and forcing a fresh realtime subscription on explicit open.
- Added a complete New Year skin with midnight-blue, pine-green, cranberry and warm-gold colors, animated garland and snowfall, twinkling decorations, themed component borders and an original vector winter-night chat wallpaper.
- Expanded the seasonal sticker shelf and exposed the New Year theme during registration and in appearance settings.
- Bumped the app CSS and JavaScript cache keys so the updated styles and bundle are actually requested by clients.


## Release gate — browser bundle rebuild

This commit explicitly opts in to the verified release workflow. The generated browser bundle must be rebuilt from the current modular sources and published only after the full verification job succeeds.

## Verified publication safety

The publisher now compares every generated browser asset and its source inputs before reusing a verified build on a newer main commit. It may carry generated assets forward only when those inputs are unchanged; it preserves unrelated commits and refuses publication if any browser input moved.

## Regression-suite corrections

- Updated the cache-key assertion to match the intentionally rotated winter asset version.
- Corrected the marketplace fixture assertion to verify the administrator wallet remains unchanged during seller settlement.

## Browser interface release gate — 2026-12-19

- Re-run the complete verified browser build after correcting the bond lifecycle fixture contract assertion. The browser bundle is generated from src/app.js and copied into assets/js by scripts/build-cloudflare.mjs; the dedicated publisher commits those generated assets only after the full verification job succeeds.
- The current release includes the full-screen public profile, direct-message header cleanup, New Year theme styles, and same-conversation reopen lifecycle changes from the modular source tree.

## Regression fixture contract correction

- Corrected both SQL literal assertions in the channel-securities integration fixture: expired order status and matured instrument status are quoted PostgreSQL text values. The previous assertion compared unquoted fragments and failed despite correct SQL fixture behavior.

## Browser bundle synchronization after runtime bridge hardening

- Rebuild the generated browser entrypoint from the current main source after the legacy bridge contract was tightened and the retired creation fallback was removed.
- Keep the existing immutable v4.1.8-iteration.243 release record unchanged; the publisher now treats an already-published release as an idempotent no-op after publishing verified browser assets.
