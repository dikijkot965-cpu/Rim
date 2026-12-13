# RIM Financial Cash Requests v1

## Scope

This module adds a manual-review workflow for external deposit and withdrawal requests. It is not a payment processor, bank, acquiring service, or automated settlement integration.

- Deposits remain pending until an administrator confirms that the external transfer was actually received.
- Withdrawals reserve the user's internal ledger balance when the request is created.
- An administrator must make the external payout independently, then confirm the payout in RIM. Only then is the internal withdrawal posted.
- Rejected withdrawals release their reserve.
- Every confirmed request creates a balanced, append-only internal ledger transaction.
- RPC authorization is enforced in PostgreSQL using `public.app_user_roles`; client-side UI checks are not trusted.

## User workflow

1. User chooses a currency and amount.
2. User submits a deposit or withdrawal request with a transfer method and reference/contact details.
3. User sees the request status in "Мои заявки".
4. Deposit instructions configured by an administrator are displayed in the deposit form.
5. The user does not receive internal ledger credit merely by submitting a deposit request.

## Administrator workflow

1. Configure deposit instructions per active currency using the administrative form.
2. Review pending requests in the "Эмиссия" workspace.
3. For deposits, verify the external funds arrived before selecting "Подтвердить исполнение".
4. For withdrawals, perform the external payout first, then confirm it and optionally enter an external reference.
5. Reject invalid requests; withdrawal reserves are released automatically.

## Data handling

- The application deliberately does not collect full card numbers, CVV, PINs, passwords, or one-time codes.
- Users provide a phone-transfer destination or bank-account details only. If card payouts are later required, use a PCI-compliant payment provider and tokenized references; do not store PAN in RIM.
- Transfer details are visible only through administrator-authorized RPCs.
- Payment instructions are visible to authenticated users.

## Deployment

Migration: `20261213044742_rim_financial_cash_requests_v1.sql`.

The migration is committed to the repository but is **not confirmed applied to production**. Apply it through the project's reviewed Supabase migration process before enabling the UI in production. No claim of production database deployment is made by this commit.

## Known limitation

The request submitter invokes the existing RIM Web Push endpoint. If VAPID is configured and an administrator has an active push subscription with notifications enabled, the administrator receives a push alert. The notification claim is owner-bound and idempotent. If push is not configured or delivery fails, the request remains visible in the administrator queue when the finance panel is opened or refreshed; the UI reports that push was not delivered. The administrator can enable a device subscription from the Emission workspace. At deployment time the production project had zero push subscriptions, so an administrator must enable push on their device and the VAPID secrets must be configured before alerts can be delivered.
