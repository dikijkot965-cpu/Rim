# RIM Username Market

Status: implementation staged in `supabase/archive/unapplied/20261220160000_rim_username_market_v1.sql`. It has not been applied to the production Supabase database.

## Scope

The username exchange is an internal RIM marketplace for profile handles. It uses RIM Ledger currency only; it has no external payment rail or cash-out.

- Browse active username listings by handle fragment and currency.
- Sell an owned profile handle by selecting a replacement handle. The seller's profile and the global registry are switched to the replacement in the same database transaction that creates the listing.
- Buy a listed handle. The buyer's internal Ledger transfer and profile-handle change commit atomically.
- Superadmins can list globally unclaimed handles from platform inventory.
- Sellers and superadmins can cancel listings. A seller cancellation restores the original handle and releases the temporary replacement only if the seller still uses that replacement; it never overwrites a newer profile username.
- Listings expire after 30 days; a pg_cron job releases expired handles every ten minutes. Expiry restores the seller's original handle when the profile still matches the listing's replacement, otherwise it safely releases the stale listing handle without rewriting the profile.
- On purchase, the buyer's previous handle is released in the same transaction that assigns the purchased handle.

## Global namespace and collision handling

The registry spans profile, channel, and bot usernames:

- `public.profiles`
- `public.channels`
- `public.rim_bots`
- `public.rim_rin_bot_registry`
- `public.rim_system_bot_registry`

The migration backfills unique handles into `rim_private.username_registry`. If a handle is already used in more than one namespace, it is written to `username_registry_conflicts` and is not made tradable. This deliberately avoids choosing an arbitrary owner or taking an existing identity. Reserved platform handles are also excluded from trading.

Triggers keep the registry synchronized when a profile, channel, or bot username changes. Direct client access to the registry and listing tables is revoked; all actions go through authenticated RPCs.

## RPC contract

- `rim_username_market_listings(p_query, p_currency_code, p_limit)`
- `rim_username_market_my_listings(p_limit)`
- `rim_username_market_can_admin()`
- `rim_username_market_create_listing(p_handle, p_replacement_handle, p_price_minor_units, p_currency_code)`
- `rim_username_market_admin_list_unclaimed(p_handle, p_price_minor_units, p_currency_code)`
- `rim_username_market_buy(p_listing_id, p_idempotency_key)`
- `rim_username_market_cancel_listing(p_listing_id)`

Purchase settlement calls the existing `rim_finance_transfer` RPC inside the same PostgreSQL transaction as the registry and profile updates. The derived Ledger idempotency key includes the listing ID, preventing reuse of a client key across different name listings from replaying an unrelated payment.

## Important invariants

1. A handle cannot be listed if it is claimed, reserved, or quarantined as a namespace conflict.
2. A user listing requires the seller to own the current handle and choose an available replacement handle.
3. A platform listing requires the `superadmin` role and checks all five identity namespaces before reserving inventory.
4. A purchase locks the listing and registry row, transfers internal currency, releases the buyer's previous handle, changes the registry owner, and updates the buyer profile atomically.
5. A repeated purchase with the same buyer, listing, and idempotency key returns the original settlement result.
6. No direct `anon` or `authenticated` table privileges are granted on private username tables.
7. A seller's replacement handle is claimed in the registry before the profile update; a buyer's former handle is released when the profile changes.
8. Cancellation and expiry restore the seller's original handle before changing the profile, so the registry trigger sees a valid claimed target and cannot create an orphaned profile/registry mismatch.
9. Platform inventory is inserted into the global registry as unclaimed before the listing row is created, satisfying the listing-to-registry foreign key under concurrent reservations.

## Tests

- `tests/username-market-service.test.js`
- `tests/username-market-migration.test.js`
- `tests/username-market-workspace-ui.test.js`
- `tests/sql/username-market.integration.sql`

The SQL integration fixture is intended for the disposable PostgreSQL 17 financial integration database. It creates a deliberate cross-namespace collision and verifies quarantine, user-to-user transfer, platform inventory sale, exact Ledger settlement, idempotency, cancellation, expiry restoration, buyer-handle release, registry consistency, and cross-namespace uniqueness. Profile and channel reads/updates in the authenticated test role are constrained by owner-scoped RLS; private registry assertions run only in the privileged audit block.

## Rollout boundary

Do not apply the staged migration to production until the isolated PostgreSQL 17 fixture passes and the live schema has been rechecked for all five source tables, username constraints, and Ledger RPC signatures. Existing cross-namespace collisions must remain quarantined until an administrator explicitly resolves them.
