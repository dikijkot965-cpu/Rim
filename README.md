# Русский Императорский Мессенджер (RIM)

**Версия клиентского приложения: `4.1.8-iteration.264`.** Production migration ledger: 230/230 применённых версий имеют точные локальные SQL-источники; в `supabase/migrations/` находится 234 SQL-файла, из которых 4 ожидают отдельного применения. Последняя применённая версия — `20270102062304` (`rim_security_definer_null_input_and_e2e_invite_guards`). Pending-миграции: `20261220003600` (двунаправленная доставка Telegram-каналов), `20261227183000` (channel daily analytics), `20270101110000` (server-authoritative presence), `20270101130000` (group member block consent). `supabase db push` остаётся заблокирован: каждую pending-миграцию необходимо отдельно воспроизвести и проверить на совместимость с production schema. Текущий статус сборки и публикации не считается успешным без подтверждённого зелёного workflow.

RIM — существующий мессенджер на Supabase, Cloudflare Pages/Workers и модульной JavaScript-архитектуре, в которой TypeScript постепенно становится источником истины для прикладных и композиционных модулей, а браузерный JavaScript runtime генерируется из проверенных TS-источников. Этот репозиторий продолжает исходный продукт, а не заменяет его новым приложением.

## Message composition TypeScript — 2027-01-02

- `message-timeline-surface.ts`, `message-commands-surface.ts`, `chat-audience.ts`, `pinned-messages-controller.ts` и `community-creation-surface.ts` являются авторитетными TypeScript-источниками; соответствующие JavaScript-файлы проверяются на generated-runtime parity.
- Лента и команды сообщений получают операции рендеринга, навигации, read-state, composer и reply через явные composition ports. Chat-audience routes используют ownership leases, а удаление закреплённого сообщения ожидает завершения persistence.
- В community creation typed ports охватывают браузер, DOM, профиль, lifecycle и команды групп/каналов; ошибки внешних directory/secret-chat routes обрабатываются без unhandled rejection.
- Полная миграция приложения ещё не завершена: legacy JavaScript и совместимые window routes остаются там, где их удаление требует отдельной миграции и acceptance-тестов.

## Интеграция RIN — актуальные гарантии и ограничения (18.12.2026)

- RIN доступен из RIM и использует существующую RIM-сессию; отдельный вход использует Authorization Code + PKCE S256.
- Серверная Edge Function `rim-rin` активна (v17); её `index.ts` и `feedback.js` сверены с `main`.
- Анализ общей переписки требует явного согласия на чтение от каждого человека в разговоре. Фоновое сохранение контекста требует отдельного согласия каждого участника.
- Секретные и E2E-переписки исключены. При отзыве согласия сервер повторно проверяет разрешения и очищает общий кэш контекста.
- Реальное двухаккаунтное подтверждение выдачи/отзыва согласия остаётся обязательным acceptance-тестом. До него нельзя объявлять общий сценарий полностью принятым.

## Исторический инженерный снимок — Iteration 251 (18.12.2026)

- Production migration ledger: 212/212 применённых версий и локальных SQL-источников; последняя версия `20261218194317`.
- Последний полный CI: run 3462 на application commit `36cc08514868a9b63e48ed4376c6ac30e2d6187b` прошёл полностью: 1 865/1 865 unit/regression, 6/6 Signal Relay, browser smoke 3/3, архитектурные и синтаксические проверки, сборка/упаковка Cloudflare, Docker build и smoke-тест изолированного Bot Runtime.
- Дополнительные проверки: platform hardening run 775 passed; PostgreSQL security SQL integration run 698 passed (28/28 steps); GitHub Pages deployment run 3033 succeeded. CI now rebuilds and smoke-tests the Bot Runtime container whenever `bot-runtime/**` changes. Release publishing was skipped because this was not a release-tag build.
- E2E: серверные функции активны, но реальная проверка двух аккаунтов/устройств, восстановления Android WebView и распространения отзыва устройства не завершена.
- Android: физическое устройство и завершённый emulator acceptance не подтверждены.
- Цель 10 000 одновременных пользователей не подтверждена нагрузочным тестированием.
- Zlydia: 14 диспетчеров защищены E2E/secret scope guard; статистика активности собирается только в обычных группах с установленным ботом. Прямой вызов статистического trigger function ролями `anon` и `authenticated` закрыт.
- Пользовательский runtime ботов имеет durable queue и retry/dead-letter; выделенный runtime host ещё не provisioned. Последний production snapshot: 1 active bot, 22 pending updates, 0 active claims, 0 running runtime rows.
- Не выполнять общий `supabase db push`; использовать только reviewed, versioned migrations с отдельным live-schema diff.

Подробные evidence и release gates: [docs/PRODUCTION_READINESS.md](docs/PRODUCTION_READINESS.md) и [docs/CURRENT_STATUS.md](docs/CURRENT_STATUS.md).
## Историческая инженерная работа — Iteration 216 (05.12.2026)

- Production migration `20261205062828_rim_iteration_216_group_role_mutation_serialization` locks the parent group and target membership before role updates, rechecks manager authority, preserves the owner role and rejects null/unsupported role values.

## Iteration 215 — group mutation serialization (05.12.2026)

- Production migration `20261205062548_rim_iteration_215_group_membership_serialization` now locks the parent group before validating and mutating ownership/membership. Owner transfer, member removal and self-leave no longer rely on authorization/role reads made before acquiring a lock.

## Iterations 213–214 — E2E membership removal guards (05.12.2026)

- Production migrations `20261205062300_rim_iteration_213_e2e_group_membership_removal_guard` and `20261205062405_rim_iteration_214_e2e_private_channel_removal_guard` applied. Database-level `BEFORE DELETE` guards now block member removal from E2E-required groups and private channels until atomic device-aware remove-and-rekey flows are implemented and tested. The guards cover RPCs and indirect deletion paths such as discussion membership synchronization.

## Iteration 212 — anonymous privilege hardening (05.12.2026)

- Production migration `20261205055739_rim_iteration_212_anon_grant_revoke` applied successfully. It revoked all existing `anon` privileges on tables and sequences in `public`; a fresh catalog check now reports 0 table grants and 0 sequence grants for `anon`, down from 532 grant rows and 23 sequence grants. No `authenticated` or `service_role` grants were changed.
- Six owner-managed default-ACL records remain across tables, sequences and function EXECUTE defaults for `postgres` and `supabase_admin`. Supabase rejected changes to owner-managed defaults (`42501`) and rolled back the attempted transaction. Existing-object `anon` grants were revoked separately; future default privileges remain unresolved.

## Iteration 211 — production RPC hardening (05.12.2026)

- Production migration `20261205055458_rim_iteration_211_production_rpc_hardening` applied successfully to Supabase. It hardens channel/group join RPCs, adds per-user bounds to spam-event writes, and replaces correlated daily analytics scans with grouped scans. The repository migration ledger is reconciled at 128/128 versions.
- The Iteration 210 SQL proposal files remain in `supabase/archive/unapplied/` as historical snapshots; their applicable RPC logic was promoted into the Iteration 211 production migration. The separate broad default-privilege proposal was not applied.

## Iteration 210 — audit and implementation (05.12.2026)

- Production RPC audit found that `rim_channel_join_invite()` consumed invite uses before checking whether the actor was already a member. The database trigger `rim_channel_member_ban_guard` already blocks banned inserts; the staged RPC repeats this check for defense-in-depth. The replacement serializes redemption, makes already-member redemption idempotent and increments `uses_count` only after all checks.
- Added regression tests for lock/authorization/usage-counter ordering and synchronized Iteration 210 build markers. The production replacement is now applied by Iteration 211; the archived file is retained as the original proposal snapshot.
- Extended group invite and administrator-add paths to enforce Zladen bans and prevent unprovisioned membership changes while E2E is pending/required.
- Added production bounds for `app_record_spam_event()`: 4 KiB metadata cap, non-empty event type, and a serialized 60-events/minute per-user quota.
- Reworked the admin analytics timeseries RPC in the production migration: one grouped scan per source table instead of repeated per-day correlated scans; output contract and 1–90 day range remain unchanged.

- Production-read-only аудит обнаружил избыточные права `anon` на 76 таблиц и 23 последовательности `public`; RLS включён на всех 188 таблицах, политик для `anon` не найдено. Iteration 212 отозвала существующие права `anon` на таблицы и последовательности: теперь 0 table-grant rows и 0 sequence grants. Шесть owner-managed default-ACL записей остаются для таблиц, последовательностей и EXECUTE новых функций: исполнитель миграций не имеет прав менять настройки владельцев объектов.
- Default ACL для ролей `postgres` и `supabase_admin` всё ещё содержит шесть записей `anon` для таблиц, последовательностей и EXECUTE новых функций. Попытка изменить их была отклонена с `42501` и откатилась. Отдельная широкая миграция с изменением default `EXECUTE` для `authenticated` и `service_role` не применялась.
- 3 существующие функции, доступные anon по умолчанию, являются исключительно trigger functions; их текущие права не меняются в этой миграции. 67 authenticated-executable SECURITY DEFINER функций остаются на индивидуальном аудите.
- Добавлены регрессионные проверки содержимого миграции и запрета случайного расширения grants.

- Исправлено накопление завершённых регистраций в DisposableScope: ручное освобождение и завершение таймера теперь удаляют регистрацию из активного списка. Добавлены регрессионные тесты.

- Heartbeat статуса присутствия переведён на параметрless RPC: сервер сам определяет пользователя через `auth.uid()` и устанавливает время через `statement_timestamp()`.
- Подготовлена SQL-миграция, запрещающая клиенту напрямую менять `profiles.last_seen_at`; она находится в `supabase/archive/unapplied/` и НЕ применена к production.
- При наличии RPC клиент не передаёт ID пользователя и время. До установки миграции включён узкий временный fallback только для PGRST202/42883, чтобы не ломать присутствие; другие ошибки не обходятся. После миграции fallback нужно удалить.
- Auth-state listeners голосовых сообщений и статуса присутствия освобождаются при уничтожении runtime; отложенные UI-таймеры также отменяются.
- Семь auth-state listeners приложения и композиционных модулей освобождаются при завершении жизненного цикла; действия выбора группы для Злыдня используют делегированные DOM-события вместо inline-JavaScript.
- Обработчик чёрного списка больше не накапливается при повторном открытии окна и снимается при уничтожении настроек; обработчик профиля также освобождается, временные URL предпросмотра аватара отзываются, а остановленный контроллер отклоняет новые операции.
- Действия старого окна сообщений и выбор получателя пересылки переведены на делегированные события без ID внутри inline-JavaScript.
- Добавлены регрессионные проверки RPC, скрытой вкладки и SQL-привилегий.
- Проверка Iteration 207: 942/942 unit/regression, 2/2 Signal relay; Playwright browser smoke, Cloudflare build, GitHub release и Pages deployment прошли.
- Read-only аудит Supabase: 127 миграций до Iteration 195; RPC статуса ещё не установлен; право обновления `last_seen_at` сохраняется. Зафиксированы предупреждения по leaked-password protection, SECURITY DEFINER, RLS-политикам и индексам. Отчёт: [Supabase read-only audit](docs/SUPABASE_READ_ONLY_AUDIT_2026-12-05.md).
- `db push` остаётся заблокированным до полного сравнения схемы с production.

## Последняя инженерная работа — Iteration 206 (04.12.2026)

- Исправлена обработка регистрации: сетевые сбои и тайм-ауты возвращаются как контролируемые ошибки, а сообщение о подтверждении почты не исчезает.
- После успешного восстановления очищаются поля секретной фразы и одноразового кода, даже если последующая загрузка приложения завершилась ошибкой.
- Выход из аккаунта очищает legacy-мост текущего пользователя, а не только публичное поле window.currentUser.
- Ошибка или отмена входа через Telegram больше не оставляет PKCE verifier/state в sessionStorage.
- Локальное хранилище E2E-идентичностей проверяет ключевой материал, алгоритмы CryptoKey, подпись signed prekey и уникальность одноразовых ключей; повреждённые записи отклоняются.
- Версии logger, window.RIM, события rim:ready, видимого маркера и package.json синхронизированы; CI проверяет согласованность маркеров.
- Сообщение о сбое загрузки модулей теперь выводится через textContent и DOM-элементы, без вставки текста ошибки в innerHTML.
- Release notes: [RELEASE_NOTES_2026-12-04_ITERATION_205.md](RELEASE_NOTES_2026-12-04_ITERATION_205.md).

## Предыдущая инженерная работа — Iteration 204 (04.12.2026)

- Исправлена надёжность release pipeline: номер итерации берётся непосредственно из package version; публикация блокируется при отсутствующих или неоднозначных release notes.
- Защищена упаковка исходного ZIP: локальные `.dev.vars` и состояние Wrangler/Worker исключаются, а готовый архив проверяется до публикации.
- Отмена composer сохраняет текст и тему черновика; ограничение в пять вложений проверяется при выборе файлов.
- Group/channel command services не маскируют уже выполненную серверную мутацию ошибкой последующего UI refresh; сбой обновления состояния логируется отдельно.
- E2E identity vault now validates the complete persisted device identity and prekey inventory; incomplete/corrupt records fail closed instead of being silently reused.
- Registration now handles thrown network failures and timeouts without unhandled promises; email-confirmation success remains visible after returning to the login form.
- Release notes: [RELEASE_NOTES_2026-12-04_ITERATION_204.md](RELEASE_NOTES_2026-12-04_ITERATION_204.md).

## Предыдущая инженерная работа — Iteration 203 (04.12.2026)

- E2E Realtime больше не передаёт клиентам строки таблицы с ciphertext. Подписка получает только отдельные wakeup-события с минимальными метаданными.
- За ciphertext клиент обращается к Edge Function; сервер проверяет активность и регистрацию конкретного устройства перед выдачей почтового ящика.
- Событие, пришедшее во время уже выполняющегося pull, гарантированно инициирует дополнительный проход после текущего запроса.
- Миграция БД подготовлена к применению после публикации нового клиента; до завершения миграции E2E остаётся fail-closed.
- Отчёт: [ENGINEERING_AUDIT_2026-12-04_ITERATION_203.md](docs/ENGINEERING_AUDIT_2026-12-04_ITERATION_203.md); release notes: [RELEASE_NOTES_2026-12-04_ITERATION_203.md](RELEASE_NOTES_2026-12-04_ITERATION_203.md).

## Предыдущая инженерная работа — Iteration 202 (04.12.2026)

- E2E identity vault теперь создаёт идентичность по принципу cross-tab first-writer-wins: уникальный ключ IndexedDB не позволяет двум вкладкам перезаписать друг другу ключи.
- Одноразовые prekeys извлекаются и удаляются внутри одной readwrite-транзакции; одна запись может быть выдана только одному параллельному потребителю.
- Ошибка/блокировка открытия IndexedDB больше не оставляет отклонённый Promise в кэше, а поздно открывшееся соединение после `onblocked` закрывается.
- Добавлены конкурентные регрессионные тесты для двух вкладок.
- Изменения не затрагивают SQL, протокол сообщений или production Supabase.
- Отчёт: [ENGINEERING_AUDIT_2026-12-04_ITERATION_202.md](docs/ENGINEERING_AUDIT_2026-12-04_ITERATION_202.md); release notes: [RELEASE_NOTES_2026-12-04_ITERATION_202.md](RELEASE_NOTES_2026-12-04_ITERATION_202.md).

- Основной build workflow теперь устанавливает закреплённый Playwright и Chromium и запускает браузерный smoke-набор в обязательном режиме. Отсутствие тестового раннера или падение smoke-теста блокирует публикацию сборки.
- Проверка целостности проекта сопоставляет `package.json`, корневую запись `package-lock.json` и прямые зависимости; отдельно закреплена проверенная версия Signal SDK `14.7.0`.
- Синхронизированы package, lockfile и architecture map.
- Добавлена автоматическая проверка синтаксиса inline JavaScript в `index.html`, который раньше не попадал в `node --check`.
- Исправлено дублирование голосовой кнопки и некорректный DOM-якорь при её вставке; добавлен регрессионный тест.
- Полный отчёт: [ENGINEERING_AUDIT_2026-12-03_ITERATION_201.md](docs/ENGINEERING_AUDIT_2026-12-03_ITERATION_201.md).
- Изменения: [RELEASE_NOTES_2026-12-03_ITERATION_201.md](RELEASE_NOTES_2026-12-03_ITERATION_201.md).

## Важные ограничения

- Браузерный smoke-набор не заменяет проверку на реальном Android-устройстве, live two-account E2E или нагрузочные испытания.
- Production migration ledger: 127 applied versions are reconciled with 127 local SQL files. The 54 historical migration statements recovered from Supabase retain executable SQL, but original comments/formatting and rollback arrays were not available. Keep `supabase db push` blocked until live-schema diff, local replay, and function/RLS/policy equivalence checks are complete.
- E2E для голосового аудио и медиа закрытых каналов не завершено. Локальное Signal-хранилище шифруется (OPFS SQLite; record cipher в IndexedDB fallback), но ключ хранится в том же origin: это не защита от XSS или доступа к полному профилю браузера. Внешнее/device-bound хранение ключа не реализовано.
- Цель в 10 000 одновременных пользователей остаётся проектной целью, а не подтверждённой нагрузочным тестом ёмкостью.

## Предыдущие инженерные аудиты

- [Аудит Iteration 196](docs/ENGINEERING_AUDIT_2026-11-30_ITERATION_196.md).
- [Текущий технический статус](docs/CURRENT_STATUS.md).
- [Передача инженерной сессии](NEXT_CHAT_HANDOFF.md).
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
