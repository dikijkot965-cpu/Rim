# Злыдя — архитектура платформы (Iteration 140)

## Архитектурный принцип

Злыдя — системный RIM-аккаунт и набор серверных модулей. Сообщение пользователя проходит через один SQL command-dispatch pipeline, а не через набор клиентских обработчиков. Состояние профиля глобально, настройки/права/модерация/статистика локальны для конкретной беседы там, где это необходимо.

## Текущий поток сообщения

1. Клиент RIM записывает сообщение в `chat_messages`.
2. BEFORE INSERT triggers проверяют mute и, если включён, антифлуд. Командные и контентные обработчики используют общий privacy guard и не анализируют `pending`, `required` или `is_secret` scopes.
3. После успешной вставки metadata-only trigger обновляет счётчик только в обычных группах; секретные и E2E-беседы исключены.
4. Существующий moderation handler Iteration 137 обрабатывает правила, приветствия, предупреждения, mute/ban и custom text commands.
5. Extended handler Iteration 138 обрабатывает профиль, внутренние жетоны, репутацию, заметки, жалобы, должности, награды и настройки антифлуда.
6. Отдельный onboarding trigger приветствует саму группу при добавлении бота и новых участников при вступлении; `меню`, `помощь` и `команды` показывают русскоязычный каталог; старые slash-команды сохранены для совместимости. Упоминание бота использует актуальный username, `кто` принимает UUID или username.
7. Ответ Злыди записывается как обычное сообщение с детерминированным `client_message_id`, поэтому повторная обработка не должна создавать дубликат.

## Границы доверия

- Auth user ID — первичный идентификатор; username и отображаемое имя не используются для авторизации.
- Роли проверяются на сервере при каждом вызове. Клиентские кнопки не могут быть источником истины.
- Встроенные creator/admin роли имеют приоритет над пользовательскими должностями.
- Прямой доступ к новым таблицам закрыт RLS и revoke grants.
- Внутренние жетоны не являются деньгами и не имеют cash-out или внешней ценности.
- Пользовательский код не исполняется в SQL-триггерах. Триггеры описываются JSON и должны выполнять только allowlisted actions.
- Злыдя полностью исключён из `e2e_mode='pending'`, `e2e_mode='required'` и `is_secret=true`: единый серверный guard применяется ко всем обработчикам команд, контента, приветствий и автоматизации. Metadata-only счётчики и reply-parent bookkeeping не читают тело сообщений.

## Схема модулей

- Identity/Profile: `rim_zladen_user_profiles`.
- Group roles/permissions: `rim_zladen_chat_roles`, `rim_zladen_command_permissions`, `rim_zladen_command_aliases`.
- Moderation: миграция 137 (`warnings`, `mutes`, `bans`, `audit`).
- AntiSpam/Triggers: `rim_zladen_antispam_settings`, `rim_zladen_rate_buckets`, `rim_zladen_triggers`, `rim_zladen_trigger_logs`.
- Economy: `rim_zladen_wallets`, `rim_zladen_ledger`.
- Reputation/Awards: `rim_zladen_reputation_events`, `rim_zladen_award_catalog`, `rim_zladen_user_awards`.
- Knowledge/Reports: `rim_zladen_notes`, `rim_zladen_bookmarks`, `rim_zladen_reports`.
- Engagement: `rim_zladen_polls`, `rim_zladen_poll_votes`, `rim_zladen_clans`, `rim_zladen_clan_members`.
- Scheduling: `rim_zladen_reminders` обслуживается минутным pg_cron dispatcher (production migrations `20261124085710` и `20261124085719`).
- Statistics: `rim_zladen_chat_member_stats` — message counters and timestamps only.

## Group onboarding

- Владелец/администратор открывает групповой picker или панель группы и выбирает **Подключить Злыдю к группе**.
- RIM reads the bot public username through authenticated Edge Function action `public_profile`.
- Existing `rim_group_add_member` RPC adds the bot account; the UI does not write membership directly.
- RPC добавления проверяет права на сервере; бот не получает права администратора автоматически. Групповой onboarding сообщает о подключении, а `меню`, `помощь` и `команды` открывают русскоязычный список; `/menu` остаётся совместимым.
- Member welcome substitutions: `{user}`, `{user_id}`, `{count}`.
- No onboarding, welcome, moderation-content, command, game or automation dispatcher runs in `e2e_mode IN ('pending','required')` or `is_secret=true`.

## Command control (Iteration 140)

- `псевдоним добавить имя команда`, `псевдоним удалить имя`, `псевдонимы список` управляют псевдонимами одной беседы; старые `/alias` варианты сохраняются. Встроенные имена зарезервированы.
- `правакоманд установить команда уровень`, `правакоманд включить команда`, `правакоманд выключить команда` задают индивидуальный доступ; `правакоманд список` показывает исключения. Старые slash-формы остаются совместимыми.
- `rim_zladen_command_gate` выполняется BEFORE INSERT, то есть до обоих прежних command dispatchers. Алиасы сначала приводятся к канонической команде для проверки прав; ограничение нельзя обойти синонимом.
- Внутренний alias dispatch помечается приватной транзакционной записью в схеме `private`; клиентское поле `client_message_id` не является механизмом доверия.
- `/settings` показывает настройки беседы; `жалобы` открывает очередь жалоб, а `/reportresolve` остаётся legacy-командой для обработки.
- Эти обработчики также пропускают `e2e_mode=required`.

## Следующие инженерные этапы

1. Проверить миграции 136–138 на отдельной копии PostgreSQL схемы RIM; исправить любые schema/type mismatches.
2. Написать integration tests на реальные транзакции, concurrency, RLS, role escalation, idempotency, антифлуд и ban/mute.
3. Расширить групповую аналитику и добавить тесты на ACL, concurrency и корректность статистики; проектирование сетей сообществ и каталога вести отдельно.
4. Проверить работу уже включённого pg_cron scheduler на реальных напоминаниях, retry и idempotency.
5. Развивать существующую панель Злыди: group picker, русские формы, фильтры, автоматизация и аналитика.
6. Добавлять сетевую модерацию и глобальный каталог только после проектирования согласия, апелляций и минимизации данных.

## Что не заявляется

Iteration 140 не является полным Iris clone. Некоторые таблицы остаются фундаментом, а не готовыми пользовательскими функциями. Последующие миграции Злыди применены к production и проверены транзакционными интеграционными сценариями; это не означает, что весь бот или весь RIM готов к GA.


## Инженерное дополнение — 2026-12-18

### Hot path и ответы

Архивные предложения 20261218003000 и 20261218004000 не применялись напрямую. Их безопасные части — ранние выходы из обработчиков обычных сообщений, русская нормализация команд и привязка ответов — реализованы отдельными production migrations 20261218083541, 20261218084124, 20261218084224. Необработанные игровые предложения остаются в supabase/archive/unapplied/ и не считаются функциями production.

### Аналитика и ограничения

Групповая аналитика доступна владельцу и администраторам через rim_zladen_get_group_analytics: число участников, сообщения, активность за 7 дней, активные предупреждения/муты/блокировки, топ-5 участников и последние действия. RPC проверяет auth.uid(), роль и общий privacy guard (E2E/secret); клиент не читает служебные таблицы напрямую.

Пользовательские боты остаются отдельным execution plane. isolated-vm и Docker hardening присутствуют в исходниках, но runtime-хост не развёрнут. Групповые сети, глобальный каталог групп, VIP entitlement-модель и anti-raid ещё не реализованы; для них требуется отдельная схема прав, согласий, апелляций и минимизации данных.

## Production runtime update — 2026-12-18 (supersedes earlier status notes)

- Production migrations 20261218083541, 20261218084124, 20261218084224, 20261218084848, 20261218085319 и 20261218085334 и 20261218085853 применены и зеркалируются в supabase/migrations/.
- private.rim_zladen_command_token нормализует поддерживаемые русские команды; private.rim_zladen_command_rest переводит русские подкоманды. Старые slash-команды остаются совместимыми.
- Command-only обработчики немедленно выходят для обычных сообщений. Anti-spam/control trigger продолжает проверять обычный групповой трафик.
- private.rim_zladen_attach_reply_parent заполняет reply_to_message_id для поддерживаемых ответов Злыди. Транзакционные интеграционные проверки подтвердили parent ID и маршруты меню/фильтра/триггера/псевдонима/прав.
- Group picker ожидает результат добавления, показывает ограничения владельца/администратора и E2E, не выдаёт боту права администратора и открывает панель после успешного подключения.
- Групповая аналитика загружается в панель через authenticated owner/admin RPC. Отказ для обычного участника и E2E-ограничение проверяются на сервере.
- Непроверенные игровые миграции остаются в архиве и не являются функциями production.


## User-authored bot runtime — delivery hardening (2026-12-18)

- Custom user bots run in the separate `bot-runtime/` process; this is not the Zlydia system-account command pipeline.
- The worker rotates active bot IDs in bounded keyset pages and claims a bot only when its runtime-state lease is free, expired, or already owned by the current random instance ID.
- Updates are claimed with `FOR UPDATE SKIP LOCKED`, a 90-second lease and a durable attempt counter. Successful handlers acknowledge; failures use exponential backoff and are dead-lettered after five attempts.
- The worker enforces a 256 KiB serialized update limit and a 256 KiB entry-file limit, validates bot command metadata, and disposes isolates when a bot is stopped, revoked or leased by another instance.
- Bot message capture and sends are explicitly blocked for pending/required E2E scopes and secret conversations. The runtime cannot downgrade these conversations to plaintext.
- The runtime host is not provisioned or deployed by the source change. Container hardening is not a substitute for production isolation review, observability and capacity testing.


## Iteration 249 — async lifecycle and group-console race safety

- The first-party `ZladenBotService` preserves its Result contract for rejected Edge Function/network calls, rejects malformed payload containers, and ensures the caller-selected action cannot be overwritten by a payload field.
- Owner-profile avatar updates validate non-empty size, a 3 MiB upper bound, supported image MIME types and cryptographically random object names. A failed owner-update request triggers best-effort cleanup of the newly uploaded object.
- The group console uses a monotonically increasing view generation. An older asynchronous group lookup cannot replace a newer console; delayed analytics cannot render into another group's panel; and a command whose authorization lookup completes after navigation cannot be inserted into the newly selected group.
- Quick commands, filters, triggers, greetings and custom command entry remain disabled until the system bot is actually a member of the selected group.
- UI event boundaries observe rejected promises and surface a controlled error instead of leaking unhandled rejections.
- Group-console forms lock during asynchronous submission, preventing duplicate moderation/configuration commands while preserving original disabled states.
- No database schema, production migration, E2E behavior or Telegram integration is changed by this iteration.


## Production verification — Zlydia activity-statistics scope

The production migration ledger records 210/210 exact migrations, with
`20261218154535_rim_zladen_member_stats_install_scope` applied. A read-only
catalog check on the healthy PostgreSQL 17 project confirms that the active
`chat_messages` AFTER INSERT trigger invokes
`private.rim_zladen_track_member_message()`.

The applied function:
- counts only ordinary groups;
- uses the shared E2E/secret-scope exclusion predicate;
- requires the active Zlydia system account to be a member of the group;
- excludes bot-authored messages;
- updates first/last timestamps monotonically under out-of-order inserts.

The production statistics table currently contains 4 rows in ordinary groups
where Zlydia is a member, plus 8 legacy rows in direct conversations from the
older unscoped trigger (3 without Zlydia membership and 5 with it). No current
E2E/secret-scope rows were found. The legacy direct-chat counters are not used
by group analytics, but should be removed for data minimization.

A cleanup-only migration is staged at
`supabase/archive/unapplied/20261218170000_rim_zladen_activity_stats_legacy_cleanup.sql`.
It removes rows outside ordinary installed groups and bot-authored rows; it
does not replace the already-correct production trigger function. The
PostgreSQL 17 integration scenario replays the applied function migration,
seeds legacy rows, applies the staged cleanup, and verifies both cleanup and
future-write scope. The cleanup has not been applied to production.


## Публичный каталог групп — границы приватности

Миграция `20261218193024_rim_public_group_secret_scope_guard` исправляет
публичную ветку RLS-политики `conversations_read_access`. Ранее публичный
доступ определялся только `is_private = false`, поэтому политика не
повторяла границы `is_secret` и состояний E2E.

Теперь публично обнаруживаются только группы, которые одновременно:
- имеют `type = 'group'` и `is_private = false`;
- не помечены как секретные;
- не находятся в состояниях E2E `pending` или `required`.

Доступ участника и создателя сохранён отдельными ветками политики. RPC
`rim_group_join_public` повторно проверяет закрытость, секретность, E2E и
бан группы под блокировкой строки, прежде чем добавлять участника. Проверка
повторяется на сервере и не зависит от того, что показал клиентский каталог.

Production-проверка после миграции: активная политика содержит все три
ветви доступа; функция вступления содержит отдельный secret guard;
`anon` не имеет EXECUTE, `authenticated` имеет EXECUTE. На момент проверки
в базе не было публичных групп с `is_secret = true` и не было публичных
групп в E2E-состояниях `pending|required`.
