import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const migration = await readFile(new URL('../supabase/migrations/20261217042858_telegram_channel_bridge_v1.sql', import.meta.url), 'utf8');
const atomicMigration = await readFile(new URL('../supabase/migrations/20261217043002_telegram_channel_bridge_atomic_publish_v1.sql', import.meta.url), 'utf8');
const mediaPolicyMigration = await readFile(new URL('../supabase/migrations/20261217043542_telegram_channel_bridge_channel_media_read_v1.sql', import.meta.url), 'utf8');
const multiMediaMigration = await readFile(new URL('../supabase/migrations/20261217084745_telegram_channel_bridge_multi_media_v1.sql', import.meta.url), 'utf8');
const edge = await readFile(new URL('../supabase/functions/telegram-channel-bridge/index.ts', import.meta.url), 'utf8');
const mediaHelpers = await readFile(new URL('../supabase/functions/telegram-channel-bridge/telegram-media.js', import.meta.url), 'utf8');
const privateMediaMigration = await readFile(new URL('../supabase/migrations/20261217123559_rim_telegram_private_image_bridge.sql', import.meta.url), 'utf8');
const historyMediaMigration = await readFile(new URL('../supabase/migrations/20261217125005_rim_telegram_bot_read_history_attachment_semantics.sql', import.meta.url), 'utf8');
const bidirectionalMigration = await readFile(new URL('../supabase/migrations/20261220003600_rim_telegram_channel_bridge_bidirectional.sql', import.meta.url), 'utf8');

test('Telegram bridge migration keeps bridge and delivery state private', () => {
  assert.match(migration, /enable row level security/i);
  assert.match(migration, /revoke all on public\.rim_telegram_channel_bridges, public\.rim_telegram_bridge_deliveries from public, anon, authenticated/i);
  assert.match(migration, /grant all on public\.rim_telegram_channel_bridges, public\.rim_telegram_bridge_deliveries to service_role/i);
  assert.match(migration, /unique index if not exists rim_telegram_bridge_delivery_unique/i);
});

test('Telegram bridge validates Telegram webhook secret and RIM channel ownership', () => {
  assert.match(edge, /x-telegram-bot-api-secret-token/i);
  assert.match(edge, /rim_channel_not_owned/);
  assert.match(edge, /e2e_channels_cannot_be_mirrored/);
  assert.match(edge, /telegram_bot_must_be_channel_admin/);
  assert.match(edge, /rawChatId/);
  assert.match(edge, /validUsername = \/\^@/);
});

test('Telegram bridge supports update and edit events with duplicate protection', () => {
  assert.match(edge, /channel_post/);
  assert.match(edge, /edited_channel_post/);
  assert.match(edge, /rim_telegram_bridge_deliveries/);
  assert.match(edge, /onConflict: "telegram_chat_id,rim_channel_id"/);
  assert.match(edge, /telegram_media_group_id/);
  assert.match(edge, /rim_telegram_bridge_publish_post/);
});

test('Telegram bridge mirrors photo bytes through the existing private chat-files bucket', () => {
  assert.match(edge, /storage\.from\("chat-files"\)\.upload/);
  assert.match(mediaHelpers, /MAX_TELEGRAM_FILE_BYTES = 20 \* 1024 \* 1024/);
});


test('Telegram bridge publication is atomic and service-role-only', () => {
  assert.match(atomicMigration, /create or replace function public\.rim_telegram_bridge_publish_post/i);
  assert.match(atomicMigration, /security invoker/i);
  assert.match(atomicMigration, /for update/i);
  assert.match(atomicMigration, /revoke all on function public\.rim_telegram_bridge_publish_post[\s\S]*from public, anon, authenticated/i);
  assert.match(atomicMigration, /grant execute on function public\.rim_telegram_bridge_publish_post[\s\S]*to service_role/i);
});


test('Telegram bridge webhook responds to browser preflight requests', () => {
  assert.match(edge, /Access-Control-Allow-Origin/);
  assert.match(edge, /Access-Control-Allow-Headers/);
  assert.match(edge, /x-client-info/);
  assert.match(edge, /req\.method === "OPTIONS"/);
});


test('Telegram channel media is readable only through visible channel posts', () => {
  assert.match(mediaPolicyMigration, /create policy "channel_post_media_visible_to_channel_members"/i);
  assert.match(mediaPolicyMigration, /bucket_id = 'chat-files'/i);
  assert.match(mediaPolicyMigration, /p\.image_path = objects\.name/i);
  assert.match(mediaPolicyMigration, /app_can_view_channel\(p\.channel_id\)/i);
});


test('Telegram bridge downloads all common Bot API media types with bounded file reads', () => {
  for (const field of ['photo', 'video', 'animation', 'sticker', 'video_note', 'voice', 'audio', 'document', 'live_photo', 'paid_media']) {
    assert.match(mediaHelpers, new RegExp('message\\?\\.' + field));
  }
  assert.match(mediaHelpers, /MAX_TELEGRAM_FILE_BYTES = 20 \* 1024 \* 1024/);
  assert.match(mediaHelpers, /readBoundedResponse/);
  assert.match(edge, /p_media_items: mediaItems/);
  assert.doesNotMatch(edge, /downloadTelegramPhoto/);
});

test('Telegram multi-media migration adds validated JSON attachments and a channel-scoped read policy', () => {
  assert.match(multiMediaMigration, /add column if not exists media_items jsonb/i);
  assert.match(multiMediaMigration, /jsonb_array_length\(p_media_items\) > 10/i);
  assert.match(multiMediaMigration, /create or replace function public\.rim_telegram_bridge_publish_post[\s\S]*p_media_items jsonb/i);
  assert.match(multiMediaMigration, /grant execute on function public\.rim_telegram_bridge_publish_post[\s\S]*jsonb\) to service_role/i);
  assert.match(multiMediaMigration, /jsonb_array_elements\(p\.media_items\)/i);
  assert.match(multiMediaMigration, /app_can_view_channel\(p\.channel_id\)/i);
});


test('Telegram Edge Function declares the body formatter only once', () => {
  assert.equal((mediaHelpers.match(/function telegramBody\(/g) || []).length, 1);
});


test('Telegram channel bridge accepts private messages and preserves channel post updates', () => {
  assert.match(edge, /allowed_updates: \["message", "channel_post", "edited_channel_post"\]/);
  assert.match(edge, /update\.message\?\.chat\?\.type === "private"/);
  assert.match(edge, /handlePrivateBotMessage\(update\.message, Number\(update\.update_id\)\)/);
  assert.match(edge, /rim_telegram_bot_send_message/);
  assert.match(edge, /rim_telegram_claim_notifications/);
  assert.match(edge, /url\.pathname\.endsWith\("\/dispatch"\)/);
});


test('Telegram media downloader uses a defined MIME allowlist and bounded network timeout', () => {
  assert.ok(edge.includes('isAllowedMediaMimeType(requestedMime)'));
  assert.ok(edge.includes('AbortSignal.timeout(8000)'));
  assert.ok(mediaHelpers.includes('function isAllowedMediaMimeType'));
});


test('Private Telegram bot supports bounded image uploads and media-aware notification claims', () => {
  assert.match(edge, /collectPrivateTelegramImage\(message\)/);
  assert.match(edge, /rim_telegram_bot_send_photo/);
  assert.match(edge, /rim_telegram_claim_notifications_with_media/);
  assert.match(edge, /createSignedUrl\(String\(job\.image_path\), 120\)/);
  assert.match(edge, /sendAnimation/);
  assert.match(edge, /telegram_private_image_too_large/);
  assert.match(edge, /telegram_private_image_type_mismatch/);
});


test('Private Telegram image RPCs are service-role-only and enforce user/chat/path scope', () => {
  assert.match(privateMediaMigration, /create or replace function public\.rim_telegram_bot_send_photo/i);
  assert.match(privateMediaMigration, /conversation_members/i);
  assert.match(privateMediaMigration, /e2e_mode = 'off' and is_secret = false/i);
  assert.match(privateMediaMigration, /p_image_path !~[\s\S]*telegram/i);
  assert.match(privateMediaMigration, /storage\.objects/i);
  assert.match(privateMediaMigration, /on conflict \(sender_id, client_message_id\) do nothing/i);
  assert.match(privateMediaMigration, /revoke all on function public\.rim_telegram_bot_send_photo[\s\S]*from public, anon, authenticated/i);
  assert.match(privateMediaMigration, /grant execute on function public\.rim_telegram_bot_send_photo[\s\S]*to service_role/i);
  assert.match(privateMediaMigration, /rim_telegram_claim_notifications_with_media/i);
});

test('Private image validation rejects permanent failures without Telegram webhook retry loops', () => {
  assert.match(edge, /privateImageRejectionMessage\(error\)/);
  assert.match(edge, /reason: "private_image_rejected"/);
  assert.match(mediaHelpers, /telegram_private_image_too_large/);
});


test('Private Telegram image handling acknowledges unsupported media and preserves persisted objects', () => {
  assert.match(edge, /const hasAnyMedia = Boolean/);
  assert.match(edge, /ignored_media: true/);
  assert.match(edge, /messagePersisted = true/);
  assert.match(edge, /imagePath && !messagePersisted/);
  assert.match(edge, /telegram_photo_path_invalid/);
  assert.match(edge, /conversation_membership_required/);
  assert.match(edge, /telegram_bot_not_linked/);
});


test('Private Telegram /last returns image paths and preserves safe attachment placeholders', () => {
  assert.match(edge, /rim_telegram_bot_read_messages_with_media/);
  assert.match(edge, /createSignedUrl\(String\(row\.image_path\), 120\)/);
  assert.match(edge, /sendAnimation/);
  assert.match(edge, /\[Изображение недоступно\]/);
  assert.match(edge, /\[Не удалось загрузить изображение\]/);
  assert.match(historyMediaMigration, /public\.rim_telegram_bot_read_messages_with_media/i);
  assert.match(historyMediaMigration, /m\.encryption_version is null/);
  assert.match(historyMediaMigration, /m\.encrypted_payload is null/);
  assert.match(historyMediaMigration, /c\.e2e_mode = 'off'/);
  assert.match(historyMediaMigration, /c\.is_secret = false/);
  assert.match(historyMediaMigration, /chat_message_attachments/);
  assert.match(historyMediaMigration, /m\.sticker_id is not null/);
});

test('Telegram bridge configures the exact Supabase Edge Function webhook endpoint', () => {
  assert.ok(edge.includes('const url = SUPABASE_URL.replace(/\\/+$/, "") + "/functions/v1/telegram-channel-bridge/webhook";'));
  assert.ok(edge.includes('String(current?.url ?? "") === url'));
});

test('Telegram bridge avoids redundant setWebhook calls and handles Telegram retry_after', () => {
  assert.match(edge, /getWebhookInfo/);
  assert.match(edge, /alreadyConfigured/);
  assert.match(edge, /if \(!alreadyConfigured\)/);
  assert.match(edge, /telegram_rate_limited/);
  assert.match(edge, /telegram_webhook_rate_limited/);
  assert.match(edge, /member list is inaccessible/);
  assert.match(edge, /return json\(\{ error: "telegram_bot_must_be_channel_admin"/);
});

test('Telegram bridge distinguishes Telegram network and timeout failures', () => {
  assert.match(edge, /telegram_request_timeout/);
  assert.match(edge, /telegram_network_unreachable/);
  assert.match(edge, /telegram_api_timeout/);
  assert.match(edge, /telegram_api_unavailable/);
});

test('Telegram bridge supports idempotent RIM-to-Telegram delivery with service-only state', () => {
  assert.match(bidirectionalMigration, /sync_rim_to_telegram boolean not null default true/i);
  assert.match(bidirectionalMigration, /rim_telegram_bridge_outbound_deliveries/i);
  assert.match(bidirectionalMigration, /unique index if not exists rim_telegram_bridge_outbound_unique/i);
  assert.match(bidirectionalMigration, /create or replace function public\.rim_telegram_bridge_claim_outbound/i);
  assert.match(bidirectionalMigration, /create or replace function public\.rim_telegram_bridge_finish_outbound/i);
  assert.match(bidirectionalMigration, /grant execute on function public\.rim_telegram_bridge_claim_outbound[\s\S]*to service_role/i);
  assert.match(edge, /async function handlePublishRimPost/);
  assert.match(edge, /action === "publish_rim_post"/);
  assert.match(edge, /action === "set_direction"/);
  assert.match(edge, /sync_rim_to_telegram: body\.sync_rim_to_telegram/);
  assert.match(edge, /sendAnimation/);
  assert.match(edge, /sendPhoto/);
  assert.match(edge, /rim_telegram_bridge_claim_outbound/);
  assert.match(edge, /rim_telegram_bridge_finish_outbound/);
});




test('RIM-to-Telegram admin publishing uses the current channel owner bridge', () => {
  const start = edge.indexOf('async function handlePublishRimPost');
  const end = edge.indexOf('async function handleWebhook', start);
  assert.ok(start >= 0 && end > start, 'outbound handler boundaries must exist');
  const handler = edge.slice(start, end);
  assert.match(handler, /membership\?\.role === "admin"/);
  assert.match(handler, /\.eq\("owner_id", channel\.owner_id\)/);
  assert.match(handler, /\.eq\("rim_channel_id", post\.channel_id\)/);
  assert.doesNotMatch(handler, /\.eq\("owner_id", user\.id\)/);
});

test('RIM-to-Telegram text and media captions split on Unicode code points', () => {
  const start = edge.indexOf('async function handlePublishRimPost');
  const end = edge.indexOf('async function handleWebhook', start);
  const handler = edge.slice(start, end);
  assert.match(handler, /Array\.from\(String\(post\.body \?\? ""\)\)\.slice\(0, 12000\)/);
  assert.match(handler, /messageChars\.splice\(0, 1024\)/);
  assert.match(handler, /messageChars\.splice\(0, 3800\)/);
  assert.doesNotMatch(handler, /messageText\.slice\(0, 1024\)/);
});


test('Outbound Telegram claim RPC binds a post to its bridge channel and current owner', () => {
  assert.match(bidirectionalMigration, /join public\.channel_posts p on p\.id = p_rim_post_id and p\.channel_id = b\.rim_channel_id/i);
  assert.match(bidirectionalMigration, /join public\.channels c on c\.id = b\.rim_channel_id and c\.owner_id = b\.owner_id and c\.e2e_mode = 'off'/i);
  assert.match(bidirectionalMigration, /telegram_bridge_post_scope_invalid/i);
});
