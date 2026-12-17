# RIM Finance workspace UI

This iteration refreshes the finance product surface and Tools navigation over existing finance services. Only destinations with existing application entry points are enabled; unfinished destinations remain visibly unavailable.

The production catalogue currently stores the legacy code `RUB-RIM`. Customer-facing labels render it as `RUB`, with the name `Российский рубль` and symbol `₽`. RPC payloads retain the existing stored code so existing accounts and ledger references remain addressable. This presentation alias is not a canonical database rename. A canonical rename requires a reviewed migration covering every foreign key, ledger reference, historical record, market constraint and stored function. The RUB exchange guard is staged under `supabase/archive/unapplied/`; it has not been applied to the production database. It must be reviewed and applied through the project's production migration process before claiming server-side enforcement.

Cash-in/out request records are not proof of an external bank transfer. Real RUB settlement requires an approved payment provider, verified settlement events, reconciliation and refund handling. The UI must not mark an external payment completed solely because a request was submitted.

Desktop uses a fixed left navigation rail; mobile uses a horizontal section rail and full-height panel.


## Workspace structure (December 2026)

The authenticated Tools catalogue has exactly three financial destinations: **Финансы**, **Биржи**, and **Банки**. RIN is a separate AI tool and is not part of the finance taxonomy.

- **Финансы** is a wallet workspace with separate views for overview, transfers, cash-in/out requests, history, and holds.
- **Биржи** owns the currency catalogue, currency creation controls, listing a currency pair for trading, the shared order book/trade tape, and issuance controls. Currency/assignat instruments use one exchange workspace; the interface must not invent separate markets for the same trading mechanism.
- **Банки** separates the public bank catalogue, deposit/loan products and calculators, and bank creation/product management.
- Financial administration is opened from the existing **Императорская панель**, not as a separate Tools destination.
- The RIN entry is restored in Tools through the existing rimOpenRinChat bridge.

## UX reference principles

The layout borrows general interaction patterns from SberBank Online and SberInvest: balance-first wallet overview, prominent quick actions, distinct transfer/history screens, concise product cards, and separate market navigation for instruments, quotes and trading. It does not copy Sber branding, proprietary artwork, or exact screen assets. See the [official SberBank Online redesign guidance](https://www.sberbank.ru/ru/aktivniy_vozrast/instrukcii/kak-polzovatsya-sbol/chto-izmenili-v-sberbank-onlain) and the [SberInvest market/portfolio screen reference](https://fin-plan.org/blog/mobilnoe-prilozhenie-sber-investitsii).

## Implementation boundaries

The current rim_finance_create_currency function in the tracked core migration still checks for a financial administrator. Therefore the visible currency creation control must not be described as owner-self-service until the user-owned currency RPC and its migration are safely integrated and tested. The older finance/iteration-242 branch contains application/repository calls for createMyCurrency, issueMyCurrency and getMyIssuedCurrencies, but the referenced staged SQL file is absent from that branch snapshot and the production core migration still enforces financial_admin_required. Those RPC calls therefore cannot be assumed to exist. The branch is also substantially diverged from current main, so it is not safe to merge wholesale.

Cash-in/out remains a manually reviewed internal request workflow. It is not a payment-provider integration or proof of external settlement.


## Remaining product scope

The previous Tools tiles for channel economics and financial analytics were disabled placeholders, not working features. They have been removed from the top-level list rather than presented as functional modules. Their intended destinations are channel economics inside Exchanges and financial analytics inside Banks; those screens still require real domain services and data contracts.

The current exchange runtime is the existing internal-currency order book. Pермская securities, assignats as a distinct instrument class, registered-name instruments, and future asset types are not yet implemented as complete exchange products. They must be added as instrument classes inside the same Exchanges workspace, not as additional Tools destinations.


## Owner-issued currencies (December 2026)

The staged migration `supabase/archive/unapplied/20261216110000_rim_user_owned_currencies_v1.sql` defines authenticated owner-created closed-loop currencies, but is not yet applied to production. A read-only check of the live RIM Supabase project confirms 174 migration versions through `20261213075856`; the new migration is not among them. The repository migration ledger correctly keeps `db push` blocked pending a full live-schema diff, local migration replay, and function/RLS/policy equivalence checks. Owner-specific UI controls remain disabled until the new RPC is present. Currency codes are globally unique; `RUB` and `RUB-RIM` are reserved. Each currency records its issuer and receives a distinct `issuer` asset account. Owners can issue integer minor units to RIM accounts; PostgreSQL enforces issuer identity, positive amounts, idempotency, append-only balanced ledger entries, and the optional total-supply cap under a currency-row lock.

An owner can create an exchange pair only with their own currency as the base asset and an already trade-enabled quote currency. The staged migration enables platform-issued LUN as the standard quote unit only when its issuer is a financial administrator; owners cannot activate another issuer's quote currency. Exchange administrators retain their existing ability to create approved pairs. RUB/RUB-RIM remain settlement-only and excluded from exchange pairs.

The Exchanges currency view contains separate workflows for creating an owned currency, reviewing owned currencies, issuing to an @username/UUID recipient, and listing a currency pair. These owner workflows are wired in the client but remain visibly gated until the staged server migration is reviewed and applied. The existing administrative system-currency form remains separately gated. Owner issuance is an internal ledger allocation, not real-money issuance or a redemption promise.

Validation is wired to the disposable PostgreSQL 17 financial-ledger integration workflow and Node.js service/UI contract tests. Production database application and live multi-account runtime behaviour must still be confirmed by deployment and environment-backed tests; a passing CI run alone does not apply the migration to Supabase.


## Channel equity and bonds (Iteration 247)

The Exchanges workspace now contains an **Акции каналов** view. It is wired to the channel-securities application service and the authenticated Supabase RPC adapter. Owners can select one of their channels and prepare equity or bond issuance; users can inspect a market, place limit orders, cancel open orders, inspect their positions and follow realtime trade ticks.

The server migration adds a separate append-only quantity journal for securities and reuses the existing cash Ledger for quote-currency settlement. Every fill posts both journals inside the same database transaction. Buy orders reserve cash; sell orders reserve security units. Quotes are emitted to a SELECT-only Realtime table without buyer/seller IDs or account/order IDs.

**Deployment gate:** the migration is staged in PR #95 and has not been applied to production. Until the isolated PostgreSQL 17 suite passes and the live schema/function/RLS diff is reviewed, the production UI cannot successfully call these new RPCs. The app code must not be interpreted as proof that production trading is enabled.

Bond coupon rate, interval and maturity are stored as issue terms. Coupon accrual, record-date entitlement, distribution and maturity redemption are not implemented in this iteration. Instruments are internal RIM virtual assets only; no real-world securities, external custody, deposits, withdrawals or fiat settlement are involved.
