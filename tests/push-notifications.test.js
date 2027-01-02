import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { NotificationPreferencesService } from '../src/application/notification-preferences-service.js';
import { isAllowedPushEndpoint } from '../supabase/functions/_shared/push-endpoint.js';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('push notifications include sender/chat/channel context with per-user preview control', () => {
  const source = fs.readFileSync(path.join(root, 'supabase/functions/rim-push/index.ts'), 'utf8');
  assert.match(source, /message\.body/);
  assert.match(source, /send_channel_post/);
  assert.match(source, /channel_posts_enabled/);
  assert.match(source, /show_message_preview/);
  assert.match(source, /profiles/);
  assert.match(source, /conversations/);
  assert.match(source, /status === 404 \|\| status === 410/);
  assert.match(source, /messages_enabled/);
  assert.match(source, /push_enabled === true/);
  assert.match(source, /rim_check_recovery_rate_limit/);
  assert.match(source, /function decodeVapidKey/);
  assert.match(source, /function validVapidSubject/);
  assert.ok(source.includes(String.raw`if (url.protocol === "mailto:") return /^[^@\s]+@[^@\s]+$/.test(url.pathname);`));
  assert.match(source, /publicKey\?\.length === 65/);
  assert.match(source, /privateKey\?\.length === 32/);
  assert.match(source, /if \(!configured\(\)\) return json\(\{ error: "push_not_configured" \}, 503\)/);
});

test('service worker displays server-provided chat context and focuses RIM', () => {
  const sw = fs.readFileSync(path.join(root, 'service-worker.js'), 'utf8');
  assert.match(sw, /Новое событие/);
  assert.match(sw, /showNotification/);
  assert.match(sw, /clients\.matchAll/);
  assert.match(sw, /payload\.title/);
  assert.match(sw, /payload\.body/);
  assert.doesNotMatch(sw, /event\.data\.text\(\)/);
});

test('push subscribe flow refuses insecure contexts and missing server keys', async () => {
  const service = new NotificationPreferencesService({
    client: { functions: { invoke: async () => ({ data: { error: 'push_not_configured' }, error: null }) } },
    getUser: () => ({ id: 'u1' }),
    windowRef: { isSecureContext: true, navigator: { serviceWorker: {} }, PushManager: {}, Notification: { requestPermission: async () => 'granted' } }
  });
  const result = await service.subscribePush();
  assert.equal(result.ok, false);
  assert.match(result.error.message, /VAPID public key/);
});

test('notification preferences expose message preview control and canonical service worker', () => {
  const source = fs.readFileSync(path.join(root, 'src/application/notification-preferences-service.js'), 'utf8');
  assert.match(source, /show_message_preview/);
  const normalized = source.replace(/\\u([0-9a-f]{4})/gi, (_match, code) => String.fromCharCode(Number.parseInt(code, 16)));
  assert.match(normalized, /имя, чат и текст сообщения/);
  assert.match(source, /service-worker\.js/);
});

test('financial cash request push is owner-bound, idempotent and only targets administrator subscriptions', () => {
  const source = fs.readFileSync(path.join(root, 'supabase/functions/rim-push/index.ts'), 'utf8');
  assert.match(source, /send_financial_request/);
  assert.match(source, /rim_finance_claim_cash_request_push/);
  assert.match(source, /financial_request_notification_claim_failed/);
  assert.match(source, /no_financial_admins/);
  assert.match(source, /rim-finance-request-/);
  assert.match(source, /financial_cash_request/);
});

test('E2E push notifications are generic, membership-checked and never preview plaintext', () => {
  const source = fs.readFileSync(path.join(root, 'supabase/functions/rim-push/index.ts'), 'utf8');
  const composition = fs.readFileSync(path.join(root, 'src/composition/message-commands-surface.js'), 'utf8');
  assert.match(source, /send_e2e_message/);
  assert.match(source, /e2e_scope_not_active/);
  assert.match(source, /conversation\.e2e_mode === "required"/);
  assert.match(source, /Новое защищённое сообщение/);
  assert.match(source, /not_a_conversation_member/);
  assert.match(source, /rim-push-e2e-sender:/);
  assert.match(source, /p_limit: 30, p_window_seconds: 60/);
  assert.match(source, /e2e_push_rate_limited/);
  assert.match(source, /isE2EMessage \? "e2e_message"/);
  assert.match(composition, /action: (['"])send_e2e_message\1/);
  assert.match(composition, /conversation_id: message\.conversation_id/);
  assert.doesNotMatch(composition, /body: message\.body/);
});

test('removing one push subscription preserves account push when another device remains', () => {
  const source = fs.readFileSync(path.join(root, 'supabase/functions/rim-push/index.ts'), 'utf8');
  assert.match(source, /remaining_subscriptions_lookup_failed/);
  assert.match(source, /push_enabled: \(remaining\.data \|\| \[\]\)\.length > 0/);
  assert.match(source, /account_push_enabled/);
});

test('missing local browser subscription does not disable other account devices', async () => {
  let writes = 0;
  const service = new NotificationPreferencesService({
    client: { from() { writes += 1; throw new Error('must not update account-wide preference'); } },
    getUser: () => ({ id: 'u1' }),
    notify() {},
    windowRef: { navigator: { serviceWorker: { getRegistration: async () => null } } }
  });
  const result = await service.unsubscribePush();
  assert.equal(result.ok, true);
  assert.equal(result.value, false);
  assert.equal(writes, 0);
});

test('push Edge Function validates endpoint origins before subscribe and unsubscribe operations', () => {
  const source = fs.readFileSync(path.join(root, 'supabase/functions/rim-push/index.ts'), 'utf8');
  assert.match(source, /import \{ isAllowedPushEndpoint \} from "\.\.\/_shared\/push-endpoint\.js"/);
  assert.equal((source.match(/isAllowedPushEndpoint\(endpoint\)/g) || []).length, 2);
});

test('push subscriptions accept only trusted browser push-service endpoints', () => {
  const allowed = [
    'https://fcm.googleapis.com/fcm/send/opaque-token',
    'https://updates.push.services.mozilla.com/wpush/v2/opaque-token',
    'https://web.push.apple.com/opaque-token',
    'https://wns2-example.notify.windows.com/w/?token=opaque'
  ];
  const rejected = [
    'http://fcm.googleapis.com/fcm/send/opaque-token',
    'https://attacker.example/push',
    'https://fcm.googleapis.com.attacker.example/push',
    'https://127.0.0.1/push',
    'https://localhost/push',
    'https://user@fcm.googleapis.com/push',
    'https://fcm.googleapis.com:8443/push',
    'https://fcm.googleapis.com/push#fragment'
  ];
  for (const endpoint of allowed) assert.equal(isAllowedPushEndpoint(endpoint), true, endpoint);
  for (const endpoint of rejected) assert.equal(isAllowedPushEndpoint(endpoint), false, endpoint);
  assert.equal(isAllowedPushEndpoint('x'.repeat(2049)), false);
});
