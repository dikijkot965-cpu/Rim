# ADR-0007 — RIM Market v1 seller and review workflows

- Status: Production schema applied and verified on 2026-12-27; frontend deployment blocked by missing Cloudflare GitHub App grant.
- Date: 2026-12-26

## Context

RIM Market already has a moderated catalogue, seller onboarding, one-product checkout, an internal Ledger escrow hold, order transitions, cancellation, disputes and verified-purchase review creation. The first UI did not expose a complete product detail view, review discovery, seller inventory controls or seller performance summaries.

The marketplace tables are private and are not directly readable or writable by browser roles. The application uses a Supabase RPC-only repository.

## Decision

1. Preserve the existing single-product checkout and Ledger escrow model. Do not introduce a second wallet or client-side balance mutation.
2. Expose seller inventory through authenticated RPCs. The server resolves the seller from `auth.uid()`; a client-supplied seller ID is never accepted. Stock changes are bounded and apply only to that seller's editable products.
3. Expose seller metrics as counts and settled totals grouped by currency. Never add amounts across currencies.
4. Expose review rows only for active products. Reviewer labels are bounded public display names/usernames, not account identifiers or private profile fields.
5. Extend private order history with the existing review ID so the UI can suppress duplicate review forms; the unique order constraint remains the final enforcement.
6. Promote the complete catalogue, escrow, completion and shipment chain into `supabase/migrations`; keep the original staged source copies for provenance. Apply only after PostgreSQL 17 replay and live schema/RLS/function parity pass.

## Consequences

- Product detail, review discovery, seller inventory and seller dashboard can be delivered without granting direct access to private marketplace tables.
- Seller inventory changes are serialized by PostgreSQL row updates and do not bypass the checkout's existing stock lock.
- Per-currency revenue remains arithmetically meaningful.
- The exact production migration chain is replayed by the PostgreSQL 17 fixture and applied to the connected RIM Messenger project. Post-deploy checks confirm RLS, RPC grants, age-restriction guards and foreign-key indexes. The Market catalogue starts empty; no fake listings or balances are seeded. Cloudflare Workers Builds is configured, but its GitHub repository grant is missing, so the existing Worker has not received the frontend update.

## Deferred

Multi-item cart/order lines, product questions, returns, delivery-provider verification, external payment/shipping providers and production deployment are separate decisions. The current marketplace remains an internal-ledger MVP, not a real-money payment processor or external logistics system.

## Validation

- Node service/repository contract tests.
- UI contract tests for product detail, seller dashboard, inventory and review workflows.
- PostgreSQL 17 integration fixture extended to replay the completion migration, verify review visibility, seller metrics, stock updates, buyer/seller authorization and review state in order history.
