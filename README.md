# Императорский Мессенджер (RIM)

**Текущая инженерная версия: `4.1.8-iteration.196`.** Изменения Iteration 189 опубликованы непосредственно в `main`.

RIM — существующий мессенджер на Supabase, Cloudflare Pages/Workers и модульной JavaScript-архитектуре. Этот репозиторий продолжает исходный продукт, а не заменяет его новым приложением.

## Последний инженерный аудит — 30.11.2026

Отчёт: [ENGINEERING_AUDIT_2026-11-30.md](docs/ENGINEERING_AUDIT_2026-11-30_ITERATION_196.md). Сверка production migration ledger: [PRODUCTION_MIGRATION_LEDGER_2026-11-30.json](supabase/PRODUCTION_MIGRATION_LEDGER_2026-11-30.json).

Пострелизная инженерная работа Iterations 191–195: исправлены пагинация и медиа Ленты, RLS-обход в жалобах, утечка last-seen при отключённой видимости, чрезмерные права на профили и валидация полей. Production ledger: 127 применённых миграций; 73 исполняемых SQL-файла точно совпадают с production, 54 исторических источника отсутствуют. Четыре неоднозначных снимка архивированы вне каталога исполняемых миграций. До восстановления истории `supabase db push` запрещён.

## Iteration 196 — startup, community creation and Feed

- First-login initialization is single-flight; restored Supabase `INITIAL_SESSION` enters the same startup path.
- One **Создать** action opens a unified group/channel form with public, private and secret E2E-required access modes.
- The Feed has one Twitter-style composer. `FeedPostCommandService` is the only client-side writer for `feed_posts`; channel cross-posting and local-only publishing fallbacks are retired.
- No SQL migration was added: existing atomic group/channel RPCs already satisfy the new UI contract.
- Release notes: [RELEASE_NOTES_2026-11-30_ITERATION_196.md](RELEASE_NOTES_2026-11-30_ITERATION_196.md).

## Последние изменения

## Iteration 189 — messaging, secret communities and startup

Post-release hardening: concurrent tabs now converge on one local E2E content key; failed IndexedDB opens no longer poison future retries, and late success after a blocked event is closed. Direct/group voice uploads fail closed if the E2E scope service is absent or returns an incomplete policy state.

- Voice messages now have a separate stop → preview → send/cancel flow and cannot be redirected to another chat after recording.
- Group/channel creation is delegated from the persistent modal root. Secret groups and channels are private and E2E-required from the first database insert.
- Old create RPC signatures remain available for older clients.
- Feed publishing persistence is handled by a modular application service behind the existing composer button.
- Direct-chat avatars open user profiles; the profile can create a separate secret chat.
- Signal prekey transport and optional peer identity verification are represented as separate states. Active participant devices can receive encrypted messages from the relay mailbox after reconnecting.
- The app shell is hidden until critical profile/chat hydration completes; duplicate delayed bindings and polling were removed.

Verification after post-release hardening: 840 unit/regression tests passed; 2 Signal relay integration tests passed. The iteration 189 release notes list the remaining limitations, including E2E audio, E2E channel media, and local encryption at rest.


### Iteration 187 — core/build hardening
- EventBus продолжает синхронно вызывать подписчиков, но теперь перехватывает отклонения возвращённых Promise, не блокируя издателя.
- Одноразовые подписки удаляются до вызова обработчика, поэтому повторная отправка того же события изнутри обработчика не вызывает его повторно.
- Очистка подписок безопасна при повторном вызове unsubscribe и при очистке/повторном создании очереди события.
- `clear()` и `dispose()` освобождают связанные AbortSignal listeners.
- Cloudflare build завершается ошибкой, если отсутствует закреплённый esbuild. Старый bundle или исходный код без сборки больше не принимаются как успешный production build.
- Playwright runner явно сообщает SKIP, если зависимость отсутствует; `npm run test:e2e:required` превращает отсутствие Playwright в ошибку.

### Iteration 186 — UI reliability
- Изоляция текста поля ввода между разными переписками.
- Делегированная обработка меню создания групп/каналов и действий ленты.
- Отслеживание Android `visualViewport` при открытии клавиатуры.
- Запись локальной музыки в IndexedDB до облачной синхронизации, запрос постоянного хранилища и видимый статус операций.

Полные заметки выпуска: [RELEASE_NOTES_2026-11-29_ITERATION_187.md](RELEASE_NOTES_2026-11-29_ITERATION_187.md).

## Iteration 187 verification

- Unit/regression suite: 783/783.
- Signal relay adapter tests: 2/2 (in-memory adapter, not production two-account proof).
- SDK import/browser stores, architecture/syntax checks, Cloudflare build and ZIP integrity: PASS.
- GitHub Pages deployment: PASS.
- Playwright browser E2E: not executed; a SKIP is not a pass.

## E2E

- SDK `@open-e2ee/signal-protocol-sdk@14.7.0` остаётся закреплённой зависимостью.
- В Iteration 186/187 не менялись Signal Protocol, ключи, relay, E2E SQL или политика защищённых областей.
- E2E остаётся fail-closed: защищённая область не должна незаметно переходить на открытый текст.
- Успешные in-memory relay tests не являются доказательством реальной доставки между двумя производственными аккаунтами и устройствами.
- Пропуск Playwright обозначается как SKIP, а не как выполненный browser E2E test.

## Проверки

Основные команды:
- `npm run check`
- `npm run check:syntax`
- `npm run audit:html`
- `npm test`
- `npm run test:e2e:relay`
- `npm run test:e2e:required` — только в окружении с установленным Playwright.
- `npm run build:cloudflare`

GitHub Actions собирает полный ZIP исходного проекта и SHA-256 checksum. ZIP не должен содержать `node_modules` и environment secrets; SDK tarball остаётся в `vendor/`.

## Архитектура и продолжение

- Карта модулей: [RIM_MODULE_MAP.json](RIM_MODULE_MAP.json).
- Текущий статус: [docs/CURRENT_STATUS.md](docs/CURRENT_STATUS.md).
- Передача следующей инженерной сессии: [NEXT_CHAT_HANDOFF.md](NEXT_CHAT_HANDOFF.md).
- Android/GitHub workflow: [docs/ANDROID_GITHUB_UPLOAD.md](docs/ANDROID_GITHUB_UPLOAD.md).

Успешная сборка не равна полной проверке интерфейса на реальном Android-устройстве. Не называй пользовательский сценарий исправленным до воспроизводимой проверки.
