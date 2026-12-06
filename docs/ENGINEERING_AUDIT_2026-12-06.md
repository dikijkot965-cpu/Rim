# RIM — инженерный аудит репозитория (2026-12-06)

## Область и ограничения проверки

Проверена основная ветка `main` репозитория `dikijkot965-cpu/Rim`, метаданные GitHub, полное дерево Git, последние коммиты и Actions runs/artifacts, package manifest, README, build scripts, CI workflows, Wrangler config и структура Supabase migrations.

Это статический аудит репозитория и CI-конфигурации. Он не является полноценным penetration test, не подтверждает фактическую безопасность production Supabase и не заменяет нагрузочные испытания. Production SQL не изменялся.

## Снимок репозитория

- Default branch: `main`.
- Последний проверенный commit: `378febcd12c7b19374bfd82acdd9fc3a2ff698c8`.
- GitHub API repository size: 43,868 KiB (примерно 42.8 MiB) на момент повторной проверки.
- Текущее Git tree: 1,274 файлов, 89 каталогов, 35,497,690 байт файлов.
- В дереве: 764 JS, 226 SQL, 199 Markdown, 18 WebP, 9 TypeScript/TSX и другие файлы.
- `supabase/migrations/`: 156 файлов; production migration ledger от 2026-12-06 подтверждает 156/156 exact matches, 0 missing local sources и отсутствие duplicate versions. Последняя версия ledger: `20261206085934` (`rim_fk_supporting_indexes_high_value`).
- `supabase db push` корректно остаётся заблокирован до полного live-schema diff, локального replay и проверки эквивалентности функций/RLS/policies.
- GitHub Actions artifacts: 476 активных (все 476 записей API помечены как неистёкшие), суммарно 8,537,343,141 байт (~8.54 GB / 7.95 GiB).
- 30 артефактов `github-pages` занимали 419,520,384 байта (~400 MiB).
- 83 артефакта основного RIM build workflow занимали ~1.12 GB.
- Старые workflows Iteration 175/176/177 вместе создали 201 артефакт на ~4.05 GB.

## Сильные стороны

1. **Воспроизводимая установка зависимостей.** Есть `package-lock.json`, используется `npm ci`, основные зависимости и Node runtime закреплены. Signal SDK закреплён на проверенной версии.
2. **Разделение приложения на модули.** Есть `src/`, отдельные entrypoints и esbuild splitting для загрузки чанков; тяжёлые E2E ресурсы не обязаны загружаться в начальном пакете.
3. **Одно-origin доставка критичных клиентских зависимостей.** Supabase JS и SQLite worker/WASM собираются в локальные ресурсы, снижая зависимость от стороннего CDN в браузере.
4. **Неплохой CI-контур.** Проверяются архитектурная целостность, синтаксис JS и inline scripts, HTML, unit/regression tests, браузерный smoke и E2E relay.
5. **Внимание к безопасности базы.** В истории есть миграции по RLS/privileges, защите E2E membership, сериализации групповых изменений и ограничению RPC. README фиксирует, что часть E2E операций остаётся fail-closed.
6. **Осторожность с production migrations.** В документации прямо запрещён безусловный `db push` до сравнения локальной схемы с production; восстановленные исторические SQL-файлы не объявляются автоматически эквивалентными применённой схеме.
7. **Защита сборочного пакета.** Основной build workflow исключает локальные env/Wrangler state, проверяет ZIP и создаёт SHA-256 sidecar.

## Существенные слабые стороны и риски

### P0 — накопление Actions artifacts

476 активных артефактов занимают около 8.54 GB. Для GitHub Free опубликованное включённое хранилище Actions artifacts составляет 500 MB; фактический тариф/биллинг владельца нужно проверить в настройках аккаунта. Публичный репозиторий освобождает стандартные hosted-runner минуты от оплаты, но это не означает неограниченное хранение артефактов.

Особенно затратны исторические workflows Iteration 175/176/177: все они запускались на pull request в `main`, хотя были созданы для старых веток. В одном PR-запуске 6 декабря одновременно выполнялись несколько поколений проверок. Основной workflow также хранил архив, который на push в `main` дублирует опубликованный GitHub Release.

**Исправление в отдельной ветке:** старые workflows 175/176/177 и дублирующий `rim-ci.yml` переведены в ручной режим `workflow_dispatch`; legacy workflows 175–178 теперь хранят вручную создаваемые архивы 3 дня, а основной workflow использует короткоживущий 3-дневный artifact только для публикации с main. На main архив уже публикуется как GitHub Release, поэтому второй экземпляр Actions artifact не нужен.

Существующие 476 артефактов этими изменениями не удаляются. Их массовое удаление может уничтожить исторические сборки и требует отдельного решения владельца.

### P1 — дублированные generated outputs в Git

`dist/` содержит 170 файлов (~9.94 MiB), `cloudflare-pages/` — 171 файл (~9.94 MiB). Оба каталога создаются `scripts/build-cloudflare.mjs` на каждой production-сборке. При этом Wrangler указывает `assets.directory: ./dist`, а Pages output также формируется build script. Это результаты сборки, а не первичные исходники.

Размеры текущих файлов показывают расхождение поколений: `dist/assets/js/rim-app.bundle.js` и `cloudflare-pages/assets/js/rim-app.bundle.js` имеют около 6.64 MB, тогда как root `assets/js/rim-app.bundle.js` — около 0.92 MB. Следовательно, закоммиченные deployment snapshots не синхронизированы с текущим root browser bundle. Build workflow пересоздаёт каталоги перед проверкой/деплоем, но не коммитит их.

**Исправление в отдельной ветке:** `/dist/` и `/cloudflare-pages/` добавлены в `.gitignore`. Их удаление из Git tree должно выполняться только после подтверждения, что все deploy-пути вызывают `npm run build:cloudflare`; build script продолжит генерировать эти каталоги локально и в CI.

### P1 — несколько поколений CI

В репозитории сохранялись отдельные workflows старых итераций, которые запускали пересекающиеся проверки и архивирование. Это увеличивало число параллельных job, создаваемых архивов и объём диагностики. Они переведены в ручной режим, не удалены из истории и доступны для ручного запуска.

### P1 — избыточные права GitHub Actions token

Риск устранён в инженерной ветке: workflow-level token теперь имеет только `contents: read`; сборка, установка зависимостей и тестирование выполняются в отдельном read-only job. Write permission выдан только job `publish-main`, который запускается после успешной проверки и только на push в `main`. Этот job не устанавливает зависимости и не запускает проектные build scripts. Дополнительная проверка публикации теперь закрепляет checkout за точным `github.sha`, прошедшим verifier, вместо повторного checkout подвижной ветки `main`; перед публикацией ZIP проверяется командой `sha256sum --check`. Новые проверки закреплены в `tests/ci-policy.test.js`. Эти изменения находятся в PR, а не в `main`; новый CI-запуск для последних двух коммитов ещё должен подтвердить их корректность.

### P1 — размер стартового клиентского приложения

В дереве есть несколько крупных сгенерированных JS-файлов и E2E/WASM ресурсов. Сам факт большого общего набора ресурсов не доказывает, что всё загружается при старте: build script использует dynamic chunks. Нужны измерения реального initial transfer/parse, Lighthouse на мобильной сети и проверка cache headers. Нельзя оценивать производительность только по сумме файлов в Git.

### P1 — сложность миграционной истории

В `supabase/migrations/` 156 файлов, плюс архивы и диагностические SQL. README описывает 128 reconciled migration versions на момент последней сверки, поэтому количество файлов нельзя считать количеством применённых production migrations. Нужны автоматические проверки уникальности timestamp/name, миграционного ledger, replay на чистой БД и schema diff. Любое squash/перенумерование старых production migrations рискованно.

### P2 — проверка качества и масштабирования

Текущие unit tests и browser smoke — полезный фундамент, но не подтверждают:
- одновременную работу 10,000 пользователей;
- задержки и пропускную способность Realtime;
- конкуренцию при отправке/доставке E2E сообщений и изменениях membership;
- восстановление после сетевых разрывов на реальных Android-устройствах;
- устойчивость к злоупотреблениям RPC/Storage и сценариям межпользовательского доступа.

Нужны отдельные нагрузочные сценарии, профилирование SQL/Realtime и Android device matrix. Цель 10,000 concurrent users пока нельзя считать доказанной ёмкостью.

## Session revocation semantics — important limitation

Read-only inspection of `rim_user_revoke_session`, `rim_admin_revoke_session`, `rim_user_list_sessions` and `custom_access_token_hook` found that the revoke RPCs delete the matching row from `auth.sessions`. The custom access-token hook currently enforces the special seed-only-account lifecycle; it does not validate every ordinary user's `session_id` on each API request.

**Additional seed-only finding:** `private.rim_seed_session_authorized()` authorizes a seed-only JWT by checking only `private.rim_seed_only_sessions`. That table has no foreign key to `auth.sessions` (its only FK is `user_id -> auth.users`) and there is no trigger on `auth.sessions` to clean it up. The current `rim_user_revoke_session` and `rim_admin_revoke_session` delete from `auth.sessions` but do not delete the matching private row. More importantly, `rim_seed_only_begin` and `rim_seed_only_enable` delete other rows from `auth.sessions` while leaving the corresponding old `rim_seed_only_sessions` rows behind. Therefore a revoked seed-only JWT can continue to pass the restrictive RLS session gate until its access token expires. This is a concrete cleanup gap, not merely the generic stateless-JWT limitation.

Supabase access tokens are stateless JWTs. Removing a session row invalidates the refresh path, but an already-issued access token can remain accepted until its `exp` time. Supabase documents that the standard default JWT lifetime is one hour and recommends checking the JWT `session_id` against `auth.sessions` on sensitive operations when immediate revocation semantics are required. Realtime authorization may also remain cached for an already-connected channel until token expiry or reauthorization.

**Impact:** the UI can show a session as revoked while the old device's already-issued JWT may continue to access operations that do not perform a live session check. This is not proof of a compromise; it is a limitation of stateless JWT validation that must be explicitly addressed in RIM's threat model.

**Safe remediation plan (not applied to production):**
1. Determine the current production JWT expiry and session-related Auth settings from the dashboard.
2. First repair seed-only session cleanup atomically: when deleting/replacing `auth.sessions` rows, also delete matching `private.rim_seed_only_sessions` rows; consider a carefully reviewed `auth.sessions` DELETE trigger as defense in depth. Preserve the current active session row. Add tests for begin/enable, user revoke, admin revoke and sign-out paths.
3. Add a narrowly scoped private helper that validates `auth.uid()` and the JWT `session_id` against `auth.sessions`, with fixed search_path and no direct API grants.
4. Add this check first to high-impact administrative, moderation, recovery and E2E state-transition RPCs; test valid, revoked, missing and cross-user session cases.
5. Decide whether global PostgREST pre-request enforcement is needed after measuring its latency and reviewing compatibility. It must not accidentally block service-role workers or Auth hook flows.
6. Document that existing Realtime connections may require their own disconnect/re-auth strategy.
7. Deploy only after two-account tests and a rollback plan; do not claim instant global revocation until all relevant request paths enforce it.

References: Supabase [User sessions](https://supabase.com/docs/guides/auth/sessions) and [Signing out](https://supabase.com/docs/guides/auth/signout).

## Live Supabase advisor snapshot (2026-12-06, read-only)

The connected production project's current advisor checks and `pg_proc` ACL metadata were queried read-only after confirming the project status was `ACTIVE_HEALTHY`. No SQL, DDL, migrations, Auth settings or user data were changed.

- Critical advisor findings: **0** across security, performance and health checks.
- Public-schema `SECURITY DEFINER` inventory: **126 functions**; `anon` can execute **0**; `authenticated` can execute **69**. All 69 authenticated-executable functions reference `auth.uid()` in their definitions; this is a useful first filter, not proof that every function's authorization logic is correct.
- Of the remaining functions, 39 non-trigger functions do not reference `auth.uid()` and are not executable by `authenticated`; their restricted grants and service-role/backend call paths still require separate review.
- Security warnings: **70 affected findings across two checks**:
  - leaked-password protection is disabled (1 Auth warning);
  - 69 public `SECURITY DEFINER` functions are executable by `authenticated`.
- Performance warnings: **14 tables** have multiple permissive RLS policies for the same role/action.
- All three advisor check categories reported status `complete`.

The SECURITY DEFINER warning is a review queue, not proof of 69 exploitable vulnerabilities. The read-only ACL check found no anonymous execution, and all 69 authenticated-callable functions reference `auth.uid()`. Each still needs body-level review of its authorization predicate, search_path, data access and intended callers. Do not blanket-revoke EXECUTE or convert all functions to SECURITY INVOKER: some are intentional RPCs or RLS helpers. Backend-only functions without `auth.uid()` must remain inaccessible to API roles and should be reviewed for service-role-only intent. The multi-policy findings also require semantic comparison before consolidation; live policy inspection confirms several pairs express distinct visibility and management cases. For example, `conversation_read_state` intentionally allows a direct-chat peer to read peer read-state, while `music_tracks` combines public/owner visibility with shared-track access. Blindly dropping either policy would change product behavior or privacy.

Follow-up references:
- [Leaked password protection](https://supabase.com/docs/guides/auth/password-security#password-strength-and-leaked-password-protection)
- [SECURITY DEFINER function linter](https://supabase.com/docs/guides/database/database-linter?lint=0029_authenticated_security_definer_function_executable)
- [Multiple permissive policies linter](https://supabase.com/docs/guides/database/database-linter?lint=0006_multiple_permissive_policies)

## Когда RIM упрётся в ограничения GitHub

### Git repository

GitHub рекомендует держать репозитории меньше 1 GB; менее 5 GB настоятельно рекомендуется. Для репозитория опубликован on-disk ориентир 10 GB. Предупреждение появляется при файле свыше 50 MiB, а файл свыше 100 MiB блокируется. Текущий GitHub API size — около 42.8 MiB, то есть до этих размерных ориентиров большой запас. Но API size не равен точному размеру `.git` после полного clone и не показывает весь рост истории отдельно.

При нынешнем размере дерева RIM не близок к жёсткому пределу размера репозитория. Ближайшая практическая проблема — Actions artifact storage и частые повторные CI workflows, а не Git tree.

### Actions storage и CI

Для GitHub Free официальная таблица указывает 500 MB Actions artifact storage и 10 GB cache storage per repository; стандартные hosted runners для public repositories бесплатны. Сейчас обнаруженные активные artifacts (~8.54 GB) превышают 500 MB примерно в 17 раз. Поэтому ограничение хранения уже достигнуто/превышено по объёму активных артефактов, если к этому аккаунту применяется Free quota. Требуется проверить billing/usage владельца и решить, какие исторические artifacts можно удалить.

### Структура Git

GitHub также рекомендует ограничивать ширину одного каталога 3,000 entries, глубину 50, количество branches 5,000, push size 2 GB и частоту чтения/записи. Текущее дерево не демонстрирует приближения к этим структурным пределам.

## План доведения до инженерного уровня

1. Завершить CI consolidation и ограничить artifact generation.
2. Проверить Pages/Workers deployment после исключения generated directories из Git.
3. Добавить проверку отсутствия drift между package, lockfile, version marker, generated assets и release.
4. Ввести migration replay/schema-diff gate, который блокирует небезопасный production push.
5. Усилить security regression tests для RLS, grants, SECURITY DEFINER и storage policies.
6. Добавить performance budgets для initial JS, chunk sizes, memory и mobile cold start.
7. Добавить воспроизводимые нагрузочные тесты и отдельно измерить реальную capacity.
8. Провести targeted review всех критичных auth, messaging, E2E relay и membership RPC модулей.

## Выполненные изменения этой серии

- Отключены автоматические PR/push триггеры для устаревших workflows Iteration 175/176/177; сохранён ручной запуск.
- Отключён дублирующий автоматический `rim-ci.yml`; основной Iteration 180 workflow остаётся единственным автоматическим полным verifier/release pipeline.
- Actions artifact основного workflow ограничен pull request и сроком хранения 3 дня; main release продолжает публиковать ZIP и SHA-256 как Release assets.
- В `.gitignore` добавлены generated output каталоги `/dist/` и `/cloudflare-pages/`.

Изменения находятся в отдельной ветке и не применены к `main`. До принятия PR необходима проверка GitHub Actions на этой ветке.


## Дополнительная проверка CI и Seed-only session lifecycle (2026-12-06)

### Целостность CI publication handoff

Повторная проверка обнаружила race condition: privileged publisher ранее делал checkout текущей ветки `main`, хотя release artifact был собран на SHA, который прошёл verification job. При конкурентном обновлении `main` это могло смешать результаты сборки одного commit с package version, release notes или исходным деревом другого commit. В инженерной ветке publisher закреплён на `github.sha` события, а перед созданием/обновлением GitHub Release проверяет checksum загруженного ZIP через `sha256sum --check`. Статические regression assertions проверяют оба условия. Поскольку последние изменения ещё не прошли собственный CI run, их нельзя считать окончательно верифицированными.

### Уточнение ACL и границ Seed-only доступа

Повторный read-only просмотр production ACL подтвердил, что:
- `public.rim_seed_only_begin` и `public.rim_seed_only_cancel_pending` доступны только `service_role` (плюс владелец функции); `public.rim_seed_only_enable` — только владельцу `postgres`.
- `public.custom_access_token_hook` доступна `service_role` и `supabase_auth_admin`, не API-ролям.
- `private.rim_seed_session_authorized` — `SECURITY DEFINER`, фиксированный пустой `search_path`, EXECUTE у `authenticated`; используется как restrictive Realtime policy gate.
- `private.rim_seed_only_sessions` имеет RLS, но не имеет триггеров; её единственный FK — `user_id → auth.users(id) ON DELETE CASCADE`. Связи FK с `auth.sessions(id)` нет. Прямые table grants ограничены владельцем, `service_role` и `supabase_auth_admin`.
- User/admin revoke RPC ограничивают удаление Auth session соответственно собственным `auth.uid()` и проверкой роли `superadmin`. Однако удаление строки из `auth.sessions` само по себе не удаляет соответствующую строку из private Seed-only session registry.

Это сужает риск: выявленный stale-session путь не вызван прямым доступом пользователя к private-таблице или незащищённым вызовом Seed-only setup RPC; он связан с отсутствием синхронизации жизненного цикла двух серверных таблиц. Существующий restrictive gate проверяет наличие session ID в private registry, поэтому stale registry row может продолжить удовлетворять этому конкретному gate после удаления Auth session. При этом обычный JWT Supabase остаётся действительным до `exp`, если endpoint не проверяет session ID отдельно. Официальная документация: [User sessions](https://supabase.com/docs/guides/auth/sessions) и [Signing out](https://supabase.com/docs/guides/auth/signout).

### Следующий безопасный этап

До написания production migration требуется проверить весь набор вызывающих путей для Seed-only begin/enable/cancel и определить атомарную точку удаления старых registry rows. Исправление должно сохранять текущую активную сессию, удалять private rows для удалённых Auth sessions и покрываться тестами на setup rotation, user revoke, admin revoke, local sign-out и удаление пользователя. Глобальная проверка `session_id` должна вводиться выборочно на чувствительных RPC после оценки latency и Realtime-поведения. Production DDL в этой серии не выполнялся.


### Клиентский sign-out scope: unintended global logout

Проверка `src/application/session-lifecycle-service.js` выявила ещё один поведенческий дефект: обычная команда `window.signOut` вызывала `supabase.auth.signOut()` без scope. В JavaScript SDK default scope — `global`, то есть отзыв refresh-токенов всех активных сессий пользователя, а не только текущего устройства. Для RIM, где предусмотрен список устройств/сессий и отдельный RPC для отзыва конкретной сессии, это неожиданно разрушительное поведение обычной кнопки выхода.

В инженерной ветке вызов явно переведён на `signOut({ scope: 'local' })`. Добавлена регрессионная проверка, что обычный sign-out передаёт именно local scope. Глобальный выход должен быть отдельным явно обозначенным действием, если он будет добавлен в интерфейс. Это изменение затрагивает только клиентский runtime и не меняет production Auth-настройки или базу данных.

Официальная документация Supabase подтверждает, что JavaScript default — `global`, а `local` завершает только текущую сессию: [JavaScript signOut reference](https://supabase.com/docs/reference/javascript/auth-signout), [Signing out guide](https://supabase.com/docs/guides/auth/signout).


Дополнительно закрыт частичный сценарий ошибки local sign-out: Supabase удаляет локальную сессию до best-effort server revoke и может вернуть сетевую ошибку уже после локального выхода. Ранее сервис прекращал очистку UI при любом `error`, что могло оставить экран с устаревшим аккаунтом после фактического локального logout. Теперь при ошибке сервис проверяет локальный `getSession()`: если сессия уже отсутствует, очищает состояние приложения и показывает отдельное предупреждение, что серверный отзыв не подтверждён; если локальная сессия всё ещё существует или её состояние нельзя достоверно проверить, UI сохраняется и возвращается ошибка. Добавлены тесты обоих исходов.


Последняя правка укрепляет отказоустойчивость самого lifecycle-сервиса: исключения из logger/notification hooks больше не должны маскировать результат операции авторизации или прерывать очистку локального состояния. Добавлен единый безопасный diagnostic wrapper и регрессионные тесты для падения logger, уведомления и pre-sign-out hook. Полный CI для этих последних коммитов ожидает завершения; до этого изменения считаются подготовленными, но не окончательно подтверждёнными.


### Production data check for the Seed-only registry finding

A further read-only aggregate query against the connected production project returned **0 Seed-only accounts and 0 rows** in `private.rim_seed_only_sessions`; therefore it found **0 stale Auth-session references, 0 owner mismatches, and 0 orphaned registry rows** at the time of inspection. The detailed diagnostic query also returned no rows. This means the schema/lifecycle defect is latent: no current Seed-only registry data was found to be affected by it. A standalone read-only diagnostic was added at `supabase/diagnostics/rim_seed_only_session_registry_audit.sql`, with a regression test confirming it checks both the Auth session and owning Seed-only account without performing mutations. No production data or schema was changed.


### SessionLifecycleService: expanded failure isolation and concurrency coverage

The first full CI after adding local sign-out behavior reported 1,049/1,051 passing tests. Both failures were in the new test fixture: it initialized the auth screen as visible, while the tests asserting preservation of the signed-in UI expected the auth screen to begin hidden. The fixture now models the pre-logout authenticated state correctly. This was a test setup defect, not evidence of a production regression.

Further hardening in the branch:
- The service no longer assumes that every Supabase JS version clears local auth storage at the same point relative to a failed server revoke. On an error, it inspects the actual getSession() result; unknown/unreadable state fails closed and preserves the signed-in UI.
- Realtime channel teardown is isolated per channel. Failure or timeout removing realtimeChannel no longer prevents attempting reactionChannel.
- A channel reference is cleared only when removeChannel returns ok; timeout, error, missing API, or thrown exception preserve the reference for diagnosis instead of falsely recording successful teardown.
- Regression tests cover independent channel failures, timeout, missing removal API, session-state read failure, concurrent logout suppression, and retry after a failed logout. The fixture also verifies that diagnostics and notification failures cannot mask the auth result.

The repository pins @supabase/supabase-js@2.49.8 and @supabase/auth-js@2.69.1; current online documentation can describe newer SDK behavior. The implementation therefore deliberately checks the actual local session after an error rather than depending on a newer SDK's cleanup ordering. No dependency version was changed in this work.


### GitHub Actions runtime maintenance and immutable action references

The previous workflow used checkout/setup-node v4 and artifact actions v4. The CI logs showed GitHub's Node 20 deprecation warning and runtime forced to Node 24. The active workflow now uses reviewed immutable commit references for checkout v6, setup-node v7, and upload/download-artifact v7. Their action manifests were fetched from the exact referenced commits and verified to declare Node 24 runtimes. Regression assertions pin these four exact commits so a floating tag or accidental downgrade cannot silently re-enter the release workflow. The application test runtime remains explicitly Node 22.12.0 to satisfy the repository's engines floor; this action-runtime change does not change the app's Node compatibility target.


### CI verification and release archive compaction (2026-12-06)

The active Iteration 180 workflow completed successfully for commit `d012ad7c409a04d899435d279b2672dd9b2de0a8`: 1,058/1,058 unit and regression tests passed, Signal relay integration tests passed 2/2, required browser smoke tests passed, architecture/syntax checks passed, Cloudflare assets built, and the source ZIP passed `unzip -t`. The privileged `publish-main` job was correctly skipped for the pull-request event. This verified commit remains on the draft engineering PR and has not been merged to `main`.

A packaging review found that `build:cloudflare` creates both `dist/` and `cloudflare-pages/`, while the release ZIP is assembled from the repository root. The production browser bundle is already copied to the tracked root `assets/js/` path, so including both generated deployment trees duplicates build output in the downloadable source archive. The active workflow now excludes these two generated directories and performs a post-archive listing check that fails if either directory appears in the ZIP. Regression assertions enforce both the exclusion patterns and the archive-content guard. The new workflow/test change is awaiting its own CI run; it is not considered verified until that run succeeds.

### Manual workflow supply-chain consistency

A second pass across every retained workflow found that the four manual-only legacy workflows still referenced mutable v4 action tags even after the active workflow had been hardened. Manual dispatch is still an executable CI path, so leaving those references floating would have preserved an avoidable supply-chain gap. All 11 action references in the four retained manual workflows now use the same reviewed immutable commits as the active build workflow (checkout v6, setup-node v7, upload-artifact v7). The policy test now parses every retained workflow and checks all 15 action references against the explicit reviewed SHA allowlist; an unknown action, tag, branch, or changed commit fails the test. The exact action manifests for these commits were fetched from their owning upstream repositories; the v6/v7 actions declare Node 24 runtimes, while the project build/test runtime remains Node 22.12.0. This change is in the draft engineering PR and requires a fresh CI run before being treated as verified.

### Full workflow inventory and legacy publisher isolation

The complete .github/workflows/ directory contains seven workflows, not only the five previously covered by the first policy test. The second pass included iteration-178-build.yml and rim-e2e-sdk-download.yml in the action audit. This exposed a more important legacy issue: Iteration 178 still granted contents: write to the same job that installed dependencies and executed the build/test scripts, then pushed generated assets to main. Since Iteration 180 now owns the isolated verified publisher, Iteration 178 has been reduced to a read-only manual validation/package workflow; its direct push step was removed. Its source ZIP also excludes node_modules, duplicate generated deployment trees, archives, environment files, .dev.vars, Wrangler state, and Worker state. The SDK bootstrap workflow remains read-only and its setup/upload actions are now SHA-pinned. Regression tests now cover all seven workflows and all 21 action references, as well as the removal of the Iteration 178 write-token path. A fresh CI run is required to validate this final set of changes.

### Final CI verification after complete workflow audit (2026-12-06)

The expanded workflow/security changes passed the full active Iteration 180 pipeline on commit `84ea4a8807727e93bbba16074c631576d6133386` (Actions run `47659227799`). Results: **1,061/1,061 unit and regression tests passed**, Signal relay integration **2/2 passed**, required browser smoke tests passed, architecture/syntax/inline-script/HTML checks passed, Cloudflare build passed, and the source ZIP passed integrity validation. The privileged publisher was correctly skipped because this was a pull-request run. This confirms the tested branch head at that commit; subsequent source changes require a new run. The PR remains draft and unmerged; production Supabase and `main` were not changed.


### Legacy workflow action supply-chain consistency

An initial review found that Iteration 175, 176, 177 and `rim-ci.yml` still used floating `@v4` tags. The subsequent full inventory covered all seven workflows: Iterations 175, 176, 177, 178, 180, `rim-ci.yml`, and `rim-e2e-sdk-download.yml`. Their 21 external action references now match a reviewed action-to-commit allowlist. The Iteration 178 and SDK bootstrap workflows retain their intended triggers and read-only permissions; no legacy publisher was reintroduced.

The CI policy regression test now inspects all seven workflows, parses action references from both shorthand and named-step entries, verifies each action/commit pair, and asserts the complete expected reference count (21). During review, an initial test implementation had over-escaped newline and regular-expression literals; those were corrected before the current-head CI run. The complete seven-workflow assertion passed in run 47663552632 for commit a460c2afbad3c667c9d5070a4e7b5054f1cf899e.


### Session teardown: bounded waits and DOM-independent logout

A second review of `SessionLifecycleService` found that teardown failures were isolated, but a promise that never settled could still hold the logout operation indefinitely. Realtime channel removal now has a bounded wait (3 seconds by default); a timeout preserves the channel reference for diagnosis and allows the local auth logout to proceed. Pre- and post-sign-out lifecycle hooks also have bounded waits (5 seconds by default), preventing a stalled integration hook from holding the logout lock. The hook invocation preserves its original receiver context.

The service now treats DOM updates as optional presentation work: missing or throwing document access no longer turns a successful auth logout into a reported service failure. Added regression coverage for a never-settling realtime unsubscribe, never-settling pre/post hooks, and an environment with no document object. Existing guarantees remain: only local Supabase sign-out is requested, session state is checked after a revoke error, realtime cleanup is isolated per channel, and logger/notification failures cannot mask the auth result.

These changes passed the full CI run 47663552632 for commit a460c2afbad3c667c9d5070a4e7b5054f1cf899e; no production database or `main` changes were made.


### Final verification for bounded session teardown and workflow inventory

The full verification run 47663552632 completed successfully for commit `a460c2afbad3c667c9d5070a4e7b5054f1cf899e`. Results:
- Unit and regression suite: **1,068/1,068 passed**.
- Signal relay integration suite: **2/2 passed**.
- Required browser smoke tests passed.
- Architecture, syntax, inline-script and HTML checks passed.
- Cloudflare browser/Pages build and source ZIP integrity checks passed.
- The privileged publisher was skipped as expected for a pull-request event.

This is the first full green run containing the bounded Realtime/hook teardown tests, DOM-independent logout checks, and the all-seven-workflow/21-action immutable-pin policy test. The PR remains draft and unmerged; the run made no production changes.


### Fail-closed handling for malformed local session inspection

A focused review of the sign-out error path found that a malformed or incomplete `auth.getSession()` response could be mistaken for proof that local storage had been cleared. The prior predicate treated a response with no `data.session` field as an absent session. That is not a safe inference: only an explicit, error-free `data.session === null` response establishes the cleared state.

The service now preserves the signed-in UI when the session response is missing, malformed, reports an error, or contains an undefined session. A new regression test covers all four incomplete-response shapes. This is a defensive correction to the local logout boundary; it does not change successful sign-out behavior or revoke other devices. CI for this latest correction is pending.

### Draft migration: Seed-only registry cleanup on Auth session deletion

A draft migration was staged outside the applied migration inventory at supabase/archive/unapplied/20261206120000_rim_seed_only_session_registry_auth_cleanup.sql.

- It creates a narrowly scoped SECURITY DEFINER trigger function with an empty search_path.
- An AFTER DELETE trigger on auth.sessions removes only the private.rim_seed_only_sessions row whose session_id and user_id both match the deleted Auth row.
- The function has no direct EXECUTE grants to API roles or service_role; the trigger invokes it as the function owner.
- This makes registry cleanup part of the same database transaction as Auth session deletion and covers existing Seed-only setup/revocation paths without editing every RPC individually.
- A static regression test checks the trigger, owner match, fixed search path, and lack of direct grants.

**Important limitation:** this migration has not been applied to production and has not yet been exercised against a disposable Supabase/PostgreSQL instance. Before merge or deployment, verify that the target Supabase Auth schema permits this trigger in the managed environment, confirm trigger ownership and table privileges, and run integration tests covering user revoke, admin revoke, Seed-only begin/enable rotation, rollback, and account deletion. The trigger remains in the draft PR until that validation is complete. No production schema or data was changed.

### Production call-path verification for the staged trigger

A fresh read-only query of the live project confirmed the current definitions of all relevant RPCs:
- `rim_user_revoke_session` deletes only the requested Auth session belonging to `auth.uid()`.
- `rim_admin_revoke_session` requires the caller to have the `superadmin` role before deleting the requested Auth session.
- `rim_seed_only_begin` and `rim_seed_only_enable` register the selected session and delete the user's other Auth sessions.
- `rim_seed_only_cancel_pending` removes the pending account and its private registry rows when setup is cancelled.

The live `auth.sessions` table has non-null UUID `id` and `user_id` columns, and the inspection found no existing triggers on that table. The staged trigger therefore matches the observed column contract and covers the four Auth-session deletion paths above. Supabase documentation describes connecting Auth data to application objects with database triggers, but the exact managed-table trigger still requires disposable-project integration validation before deployment. The live project migration list remains at 156 entries; no DDL was applied.


### Повторная проверка artifact inventory

На повторном чтении всех пяти страниц GitHub Actions Artifacts API обнаружено 476 неистёкших артефактов общим объёмом 8,537,343,141 байт (7.95 GiB). В API нет признака истечения ни у одного из этих объектов. В репозитории зарегистрировано 53 ветки; это далеко от структурного ориентира GitHub в 5,000 веток, но старые тематические ветки следует закрывать после слияния/отклонения PR, а не оставлять бесконтрольно.

В этой ревизии сроки хранения артефактов в ручных workflows Iteration 175–178 сокращены с 14 до 3 дней. Это влияет только на будущие запуски этих workflows и не меняет срок хранения уже созданных артефактов. Массовое удаление существующих архивов не выполнялось.


## Post-merge follow-up — 2026-12-06

This section supersedes earlier status statements in this document that described the CI hardening as unmerged or still on a separate branch.

- PR #48 was merged into `main` as squash commit `b73fad75ec4f72052e438adcc8eb1ed4037e92d1`. The trusted main publisher then committed the generated Iteration 210 browser bundle as `9eb15d146b78e7615d52282bb788032b4270c0d5`.
- Main verification run `47681464222`: the full `verify-build-package` job passed, including browser smoke, architecture/syntax checks, unit/regression tests, Signal relay integration and source ZIP integrity. The isolated `publish-main` job failed only at checksum verification because the sidecar contains an archive basename while the command ran from the repository root. The workflow and regression assertion are corrected in the current follow-up commit; a new main run must confirm release publication.
- GitHub Pages deployment run `47681463271` and E2E SDK network bootstrap run `47681464181` both succeeded for the merged main commit.
- Current Actions artifact inventory: 476 non-expired artifacts, 8,537,343,141 bytes (about 8.54 GB / 7.95 GiB). Retention changes apply to future artifacts only. Existing artifacts were not deleted.
- Branch inventory: 53 branches were present. The old Iteration 175 draft PRs #4 and #5 are 1,058 commits behind main and represent stale November work; they were not merged. The group-create RPC wiring branch has no service/test delta against main in the inspected files. The security/iteration-220 seed-session test and security-catalog diagnostic match files already present on main. The older quality/RPC branch is superseded by stricter checks already present in main. Older Iteration 176/179 branches are substantially divergent and were not blindly merged because they predate the current architecture and migration ledger.
- Production Supabase project `xxvcsaomkyknudoaixbs` is `ACTIVE_HEALTHY`, PostgreSQL 17.11. Production migration inventory reports 156 applied migrations. The repository ledger has 156 exact source matches and `db push` remains blocked pending schema equivalence review.
- Live Supabase issue inventory returned warnings for leaked-password protection being disabled (1) and 69 authenticated-executable public `SECURITY DEFINER` functions, plus 14 multiple-permissive-policy performance findings. Informational findings include 53 RLS-enabled/no-policy tables, 96 unindexed foreign keys and 140 unused indexes. These are review queues, not blanket instructions to revoke grants, remove policies or create indexes.
- The table inventory raised a critical RLS-disabled advisory for `private.rim_e2e_activation_context`. A separate read-only privilege check found: `anon` has no USAGE on schema `private`; `authenticated` has schema USAGE but neither `anon` nor `authenticated` has direct SELECT on this table; the table has no RLS policies and FORCE RLS is off. This reduces evidence of direct Data API exposure but does not remove the missing-RLS defense-in-depth finding. Do not apply the suggested `ENABLE ROW LEVEL SECURITY` change until the SECURITY DEFINER owner/call paths and transaction-scoped activation flow are reviewed. No production DDL was executed.
- The leaked-password protection setting is an Auth dashboard configuration and was not changed. No production schema, Auth settings, or user data were modified during this follow-up.


## Additional live database analysis — FK index inventory and branch reconciliation

A read-only catalog query ranked unindexed foreign keys by estimated table rows and scan counters. The highest estimated-row examples were four `public.chat_messages` references (`topic_id`, `forwarded_from_message_id`, `forwarded_from_user_id`, `reply_to_message_id`; approximately 115 live rows at inspection), followed by `rim_e2e_diagnostics.conversation_id` and `rim_feed_topics.parent_id`. `channels.discussion_conversation_id` had 3 estimated rows but 3,882 sequential scans; `rim_system_bot_registry.owner_id` had 18,892 index scans. These counters and estimates are small/early-stage workload signals, not sufficient grounds to create 96 indexes blindly. A new read-only diagnostic, `supabase/diagnostics/rim_unindexed_fk_audit.sql`, inventories every uncovered FK and excludes invalid, not-ready, partial, expression, and non-B-tree indexes; a regression test prevents accidental DDL in that diagnostic. Index proposals still require query-plan review and migration replay.

A targeted function inspection confirmed that the 69 public `SECURITY DEFINER` functions executable by `authenticated` all reference `auth.uid()` and have a pinned `search_path`; none of the 69 had an unpinned path in the live catalog query. The function `public.rim_e2e_activate_scope(text,uuid)` is one of the internal E2E activation paths that accesses `private.rim_e2e_activation_context`; it is owned by `postgres`, checks `auth.uid()` and manager/member authority, and has a fixed path of `pg_catalog, public, auth`. Neither `anon` nor `authenticated` can CREATE in `public`, reducing search-path object-injection exposure, but a future hardening migration should prefer an empty path with fully qualified references after integration testing.

Branch comparison did not reveal a safe missing code patch to merge from the inspected older branches:
- `fix/telegram-fetch-and-module-readiness` is older than main; its runtime error rendering uses interpolated `innerHTML` and direct auth listeners, while main uses DOM node construction and lifecycle-managed subscriptions. Its Telegram auth implementation also predates main's PKCE verifier cleanup.
- `fix/e2e-scope-repository-binding` contains a regression test already present on main; its application composition is older.
- `fix/e2e-group-create-rpc-wiring` has identical group command service and unit-test contents in the inspected files.
- `security/iteration-220-seed-rls-regression` has the same seed-only RLS regression test and security catalog diagnostic as main, but an older 139-migration ledger snapshot.
- `quality/rpc-contract-static-audit` is an older project-check script; main already has the RPC contract checks plus newer TypeScript, current-status and migration-ledger validation.
- `performance/iteration-221-rls-policy-cleanup` carries an earlier policy-cleanup migration snapshot superseded by the later main migrations. It was not imported because doing so would reintroduce duplicate/unreconciled migration history.
- The Iteration 176 and 179 branches contain substantially older trees and migration snapshots; no blind merge was performed.

The main follow-up commit `40edb80ce96333041ffd18c10e240921f5fd2343` passed the full workflow: **1,072/1,072** unit/regression tests, **2/2** Signal relay tests, **2/2** browser smoke tests, 458 JavaScript files syntax-checked, 133 mapped source modules checked, and ZIP integrity verified. The isolated publisher also succeeded after the checksum working-directory correction. The Iteration 210 release contains the ZIP and SHA-256 sidecar; GitHub Pages deployment succeeded.
