# ADR-0007 — RIM Market v1 seller and review workflows

- Status: Implemented in an integration branch; database rollout remains staged.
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
6. Keep the completion SQL migration under `supabase/archive/unapplied` until the complete disposable PostgreSQL 17 replay and live schema/RLS/function parity review pass.

## Consequences

- Product detail, review discovery, seller inventory and seller dashboard can be delivered without granting direct access to private marketplace tables.
- Seller inventory changes are serialized by PostgreSQL row updates and do not bypass the checkout's existing stock lock.
- Per-currency revenue remains arithmetically meaningful.
- The migration is not production-ready solely because unit tests pass; the full staged migration chain and live schema parity remain release gates.

## Deferred

Multi-item cart/order lines, product questions, returns, delivery-provider verification, external payment/shipping providers and production deployment are separate decisions. The current marketplace remains an internal-ledger MVP, not a real-money payment processor or external logistics system.

## Validation

- Node service/repository contract tests.
- UI contract tests for product detail, seller dashboard, inventory and review workflows.
- PostgreSQL 17 integration fixture extended to replay the completion migration, verify review visibility, seller metrics, stock updates, buyer/seller authorization and review state in order history.
