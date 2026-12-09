# RIM 4.1.8 — Iteration 235

**Release date:** 2026-12-09  
**Source line:** `main`  
**Build:** `4.1.8-iteration.235`

## Exchange v1

- Server-side limit-order market engine for closed-loop RIM virtual currencies.
- Price/time priority, resting-order price execution, partial fills, idempotent submissions, expiry, cancellation and self-trade prevention.
- Bid/ask funds reservations use the existing financial holds ledger.
- Each fill settles both currencies through one atomic double-entry financial transaction; immutable trade tape and aggregated order book.
- Authenticated market workspace with market selector, order form, order book, recent trades and active-order cancellation.
- Market creation is administrator-authorized in PostgreSQL; browser-side role checks are not trusted.

## Verification and production boundary

- Isolated PostgreSQL 17 integration passed (workflow 48229114000). Main CI passed: 1,297/1,297 unit/regression tests, 2/2 Signal Relay tests, 3/3 Chromium smoke tests, architecture/syntax checks, build/package/release publication. GitHub Pages deployment succeeded.
- Production migration `20261209043314_rim_exchange_v1` applied. Catalog checks confirm three RLS-protected private tables, six authenticated-only RPCs, zero anon EXECUTE and zero direct anon/authenticated table SELECT grants. No markets, orders or trades were seeded.
- Production migration ledger reconciled at 160/160; broad `supabase db push` remains blocked.
- Only internal virtual currency is supported. No real-money deposits, withdrawals, payment rails, custody or external securities.
