import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const migration = await readFile(new URL('../supabase/migrations/20261217091348_20261217110000_rim_telegram_bot_link_and_notifications.sql', import.meta.url), 'utf8');
const hardeningMigration = await readFile(new URL('../supabase/migrations/20261217091750_20261217112500_harden_telegram_dispatch_and_exclude_secret_chats.sql', import.meta.url), 'utf8');
const claimHardeningMigration = await readFile(new URL('../supabase/migrations/20261217092152_harden_telegram_claim_secret_scope.sql', import.meta.url), 'utf8');
const dispatchLeaseMigration = await readFile(new URL('../supabase/migrations/20261217093124_telegram_notification_dispatch_lease_and_timeout.sql', import.meta.url), 'utf8');
const botCommandsMigration = await readFile(new URL('../supabase/migrations/20261217094233_rim_telegram_bot_history_and_notification_commands.sql', import.meta.url), 'utf8');
const encryptedHistoryMigration = await readFile(new URL('../supabase/migrations/20261217101500_telegram_bot_exclude_encrypted_history.sql', import.meta.url), 'utf8');
const pgNetMigration = await readFile(new URL('../supabase/migrations/20261217091554_20261217111500_enable_pg_net_telegram_dispatch.sql', import.meta.url), 'utf8');
const bridge = await readFile(new URL('../supabase/functions/telegram-channel-bridge/index.ts', import.meta.url), 'utf8');
const auth = await readFile(new URL('../supabase/functions/telegram-auth/index.ts', import.meta.url), 'utf8');
const authService = await readFile(new URL('../src/application/telegram-auth-service.js', import.meta.url), 'utf8');
const settings = await readFile(new URL('../src/application/settings-shell-controller.js', import.meta.url), 'utf8');

test('Telegram identity linking binds only to the authenticated existing RIM account', () => {
  assert.match(auth, /mode === "link"/);
  assert.match(auth, /admin\.auth\.getUser\(accessToken\)/);
  assert.match(auth, /existing\.user_id !== currentAuth\.user\.id/);
  assert.match(auth, /telegram_identity_not_linked/);
  assert.doesNotMatch(auth, /admin\.auth\.admin\.createUser/);
  assert.match(authService, /mode === ["']link["']/);
  assert.match(authService, /mode: intent/);
  assert.match(authService, /requestHeaders\.authorization =/);
  assert.match(settings, /data-rim-settings-action="telegram-bot"/);
});

test('Telegram bot routing stores only identity and conversation pointers in RIM', () => {
  assert.match(migration, /create table if not exists public\.rim_telegram_user_links/i);
  assert.match(migration, /selected_conversation_id uuid references public\.conversations/i);
  assert.match(migration, /create table if not exists public\.rim_telegram_notification_outbox/i);
  assert.match(migration, /unique\(message_id,user_id\)/i);
  assert.match(migration, /client_message_id/);
  assert.match(migration, /grant execute on function public\.rim_telegram_bot_send_message[\s\S]*to service_role/i);
  assert.match(bridge, /handlePrivateBotMessage/);
  assert.match(bridge, /rim_telegram_bot_list_chats/);
  assert.match(bridge, /rim_telegram_bot_select_chat/);
  assert.match(bridge, /rim_telegram_bot_send_message/);
});

test('Telegram notifications are opt-in, retried and excluded from E2E and secret conversations', () => {
  assert.match(migration, /notifications_enabled boolean not null default false/);
  assert.match(migration, /rim_telegram_claim_notifications/);
  assert.match(migration, /rim_telegram_finish_notification/);
  assert.match(migration, /new\.encrypted_payload is not null/);
  assert.match(hardeningMigration, /c\.is_secret=false/);
  assert.match(hardeningMigration, /rim_telegram_dispatch_authorized/);
  assert.match(claimHardeningMigration, /c\.is_secret=false/);
  assert.match(dispatchLeaseMigration, /claimed_at timestamptz/);
  assert.match(dispatchLeaseMigration, /interval '2 minutes'/);
  assert.match(dispatchLeaseMigration, /notifications_enabled = true/);
  assert.ok(dispatchLeaseMigration.includes("c.is_secret = false"));
  assert.ok(dispatchLeaseMigration.includes("status in ('pending', 'processing')"));
  assert.match(dispatchLeaseMigration, /timeout_milliseconds := 25000/);
  assert.match(bridge, /x-rim-telegram-dispatch-secret/);
  assert.match(bridge, /rim_telegram_claim_notifications/);
  assert.match(pgNetMigration, /create extension if not exists pg_net/i);
});

test('Telegram bot webhook supports private messages and channel posts on the same token', () => {
  assert.match(bridge, /allowed_updates: \["message", "channel_post", "edited_channel_post"\]/);
  assert.match(bridge, /update\.message\?\.chat\?\.type === "private"/);
  assert.match(bridge, /configureWebhook\(\)/);
  assert.match(bridge, /action === "bot-info"/);
  assert.match(bridge, /url\.pathname\.endsWith\("\/dispatch"\)/);
});

test('Telegram bridge media fallback and dispatch are bounded', () => {
  assert.match(bridge, /mimeTypeForExtension\(extension\)/);
  assert.doesNotMatch(bridge, /MIME_BY_EXTENSION\[extension\]/);
  assert.match(bridge, /AbortSignal\.timeout\(8000\)/);
  assert.match(bridge, /p_limit: 10/);
  assert.match(bridge, /Promise\.all\(\(jobs \?\? \[\]\)\.map/);
});

test('Telegram unlink clears pending notification deliveries', () => {
  assert.match(bridge, /rim_telegram_notification_outbox/);
  assert.match(bridge, /clearError/);
  assert.match(bridge, /telegram_bot_notification_cleanup_failed/);
});

test('Telegram bot can read recent safe chat history and control opt-in notifications', () => {
  assert.match(botCommandsMigration, /rim_telegram_bot_read_messages/);
  assert.ok(botCommandsMigration.includes("c.e2e_mode = 'off'"));
  assert.ok(botCommandsMigration.includes("c.is_secret = false"));
  assert.match(botCommandsMigration, /grant execute on function public\.rim_telegram_bot_read_messages[\s\S]*to service_role/i);
  assert.match(botCommandsMigration, /rim_telegram_bot_set_notifications/);
  assert.ok(bridge.includes('command === "/last"'));
  assert.ok(bridge.includes('command === "/notify_on" || command === "/notify_off"'));
  assert.match(bridge, /rim_telegram_bot_read_messages/);
  assert.match(bridge, /rim_telegram_bot_set_notifications/);
});


test('Telegram /last excludes message-level encrypted rows even if conversation metadata is stale', () => {
  assert.ok(encryptedHistoryMigration.includes("c.e2e_mode = 'off'"));
  assert.ok(encryptedHistoryMigration.includes("c.is_secret = false"));
  const whereClause = encryptedHistoryMigration.slice(
    encryptedHistoryMigration.indexOf("where l.telegram_user_id"),
    encryptedHistoryMigration.indexOf("order by m.created_at")
  );
  assert.ok(whereClause.includes("and m.encryption_version is null"));
  assert.ok(whereClause.includes("and m.encrypted_payload is null"));
  assert.ok(encryptedHistoryMigration.includes("order by m.created_at desc, m.id desc"));
  assert.ok(encryptedHistoryMigration.includes("limit least(greatest(coalesce(p_limit, 10), 1), 20)"));
  assert.ok(encryptedHistoryMigration.includes("set search_path = pg_catalog, public"));
  assert.ok(encryptedHistoryMigration.includes("revoke all on function public.rim_telegram_bot_read_messages"));
  assert.ok(encryptedHistoryMigration.includes("grant execute on function public.rim_telegram_bot_read_messages"));
});
