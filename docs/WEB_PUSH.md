# RIM Web Push notifications

## Current implementation

RIM uses the browser Push API with VAPID. The application does not need to remain open after a browser has accepted a push subscription. The browser's push service wakes the registered service worker, which displays a system notification.

The current path is:

1. An authenticated user opens **Настройки уведомлений** and chooses **Подключить push на этом устройстве**.
2. The browser permission prompt is shown from that explicit user action.
3. RIM registers `/service-worker.js`, creates a `PushSubscription` with the public VAPID key, and sends the subscription to the authenticated `rim-push` Edge Function.
4. The Edge Function stores the endpoint and encryption keys in `public.push_subscriptions`, scoped to the authenticated user.
5. A successfully stored normal message, accepted E2E message, or published channel post invokes `rim-push`.
6. The Edge Function checks membership, per-account notification preferences and subscriptions, then sends a VAPID Web Push.
7. The service worker validates the navigation target and displays the notification. A click navigates an existing same-origin RIM window or opens a new one.

Supabase Realtime remains responsible for live updates while RIM is open. Web Push is the background delivery transport; it is not a replacement for Realtime.

## Required Supabase secrets

The updated `rim-push` Edge Function is deployed to the production RIM Supabase project (version 10). Delivery still requires a valid VAPID key pair to be present in Supabase; the available integration cannot read or verify secret values, and no secret values were changed.

Generate one VAPID key pair using a trusted local environment:

```sh
npx --yes web-push@3.6.7 generate-vapid-keys
```

Store the values as Supabase Edge Function secrets (never in Git, browser code, SQL migrations, or build artifacts).

**Dashboard route (no CLI required):** open the production project `Императорский Мессенджер` (project ref `xxvcsaomkyknudoaixbs`) at [Supabase Dashboard](https://supabase.com/dashboard/project/xxvcsaomkyknudoaixbs), then open **Edge Functions → Secrets** (in some Dashboard layouts this is under **Project Settings → Edge Functions → Secrets**). Add each name below as a separate secret and paste its matching value. Do not paste the private key into SQL Editor, GitHub, or this chat.

```sh
supabase secrets set \
  RIM_VAPID_PUBLIC_KEY="<generated-public-key>" \
  RIM_VAPID_PRIVATE_KEY="<generated-private-key>" \
  RIM_VAPID_SUBJECT="mailto:<operator-address>"
```

The public key is returned by the `public_key` action and is safe to expose to browsers; the private key is used only inside `supabase/functions/rim-push`. The subject must be a valid `mailto:` or HTTPS contact URI. The Edge Function validates the public key (65-byte uncompressed P-256 point), private key (32-byte scalar), and VAPID subject before exposing the public key or attempting delivery. The client independently validates the public key before creating a subscription. If the browser exposes a different existing application-server key, RIM removes the old endpoint from the server before creating a replacement subscription.

The production function is already deployed as version 10. Deploy the function to the intended Supabase project only after changing its source code:

```sh
supabase functions deploy rim-push
```

The function also relies on the standard Supabase Edge Function environment values `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`. Never add the service-role key to client-side code. **Important:** adding or changing Edge Function secrets in the Dashboard or with `supabase secrets set` takes effect immediately; Supabase does not require another function deployment just because a secret changed. A deployment is required when the function source changes.

## Client setup and acceptance test

1. Deploy the static RIM build to HTTPS.
2. Confirm `rim-push` is deployed (production version 10) and configure the three VAPID secrets above. Setting secrets does not require redeploying the function.
3. Sign in to RIM on an Android browser that supports Web Push.
4. Open **Настройки → Настройки уведомлений** and select **Подключить push на этом устройстве**.
5. Accept the browser permission prompt.
6. Confirm the UI reports that push is connected.
7. Send a message to this account from a different account.
8. Close the RIM tab or installed PWA and verify that the browser/OS displays the notification.
9. Tap the notification and verify that it opens the correct same-origin RIM route.
10. Repeat with a second browser/device on the same account. Removing one subscription must not disable the other.

A browser may delay delivery because of its own push service, network availability, OS battery policies, or vendor-specific background restrictions. A force-stopped browser/app or revoked notification permission can prevent delivery. Web Push cannot override those platform controls.

## Privacy and authorization

- Push subscriptions are owned by the authenticated user; an endpoint already owned by another account cannot be claimed.
- The server rechecks the sender and conversation membership before sending a message notification.
- E2E notifications contain only a generic title/body and opaque message/scope references. Decrypted message text, ciphertext, sender profile details and remote avatar URLs are not sent in the E2E notification payload.
- The service worker accepts only same-origin navigation paths and same-origin icon paths.
- Per-user preferences control push enablement, message/channel categories and previews.
- Unsubscribing one browser removes only that endpoint. The account-level push preference remains enabled while another registered endpoint exists.
- Expired endpoints (HTTP 404/410) are deleted when delivery is attempted.
- Opaque E2E notification requests are additionally rate-limited per sender and conversation (30 requests per 60 seconds); a push failure must not roll back or fail an already committed chat message.

## Troubleshooting

- **“VAPID public key” / push not configured:** verify all three `RIM_VAPID_*` secrets in Edge Functions → Secrets. Secret changes take effect immediately; redeploy `rim-push` only if its source code changed. A malformed public key is rejected before the browser creates a subscription.
- **VAPID keys were rotated:** reconnect push on each device. If the browser exposes its original application-server key, RIM removes the stale endpoint and creates a replacement; browsers that do not expose that key may require manually disabling and reconnecting push.
- **Permission denied:** enable notifications for the browser/site in Android settings; RIM cannot override a browser-level denial.
- **Subscription saved but no notification:** inspect Edge Function logs, confirm the sender's push action succeeds, verify the recipient has `push_enabled = true`, and check that at least one endpoint remains in `push_subscriptions`.
- **Works with RIM open but not closed:** verify the registered service worker controls the site and the browser has not been force-stopped or background-restricted.
- **No notification on an E2E chat:** verify that the conversation is still E2E-required and that the `send_e2e_message` action reaches the deployed function. E2E payloads intentionally have no message preview.

## Deployment boundary

Committing these files to `main` does not configure Supabase secrets, deploy the Edge Function, grant browser permission, or prove delivery on a physical Android device. Those are separate deployment and acceptance steps. No production database migration is required by this implementation batch.
