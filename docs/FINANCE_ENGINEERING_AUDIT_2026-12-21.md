# RIM finance engineering audit — 2026-12-21

## Scope and evidence

This is a repository and live-platform read-only audit snapshot. It records inspected evidence and does not claim that every repository file or every branch diff was exhaustively reviewed.

- Repository: `dikijkot965-cpu/Rim`
- Default branch: `main`
- Main head inspected: `f227f720b181deff5087758feb65c52cbb832fa4`
- GitHub branch inventory: 107 branches across two pages.
- Finance branch comparisons performed against `main`: finance audit, bank-contract integration, iterations 001/v2/v3, 002, 239–246, and tools-finance entry.
- Pull requests inspected: #98 and #99, in addition to the repository-wide PR search.
- CI runs associated with the inspected main head: financial-ledger integration, platform-hardening verification, and build-and-verification all completed successfully.
- Live Supabase inspection was read-only. No SQL mutation, migration, Auth setting change, or deployment was performed.

## Repository topology and branch findings

The repository has distinct finance, security, performance, fix, release, feature, import, audit, docs, and operations branches. The finance branch comparisons show substantial divergence from current main, so branch-wide merges are not safe.

| Branch family | Finding | Decision |
|---|---|---|
| `finance/integration-bank-contract-api-20261220` | 14 unique commits; bank service, repository, staged SQL, tests and docs | Its PR #99 is already merged. Current main contains the integration. |
| `finance/iteration-242-operational-banking` | 180 unique commits and 2,635 commits behind main | Do not merge wholesale; inspect individual unique modules only. |
| `finance/iteration-243-central-bank-policy` | 54 unique commits; policy domain/service/repository and staged SQL | Current main contains these modules. Keep SQL staged pending production review. |
| `finance/iteration-244-bank-ledger-readiness` | 60 unique commits; reserve audit and policy readiness | Relevant audit work is represented in main. |
| `finance/iteration-246-channel-assets-marketplace` | 89 unique commits; securities and marketplace increment | Main contains the newer integrated work; staged migrations remain unpromoted. |
| `finance/iteration-239/240/241` | Older workspace, pane, and precision changes; divergent histories | No wholesale merge justified. Current main already contains corresponding workspace and precision work. |
| `finance/iteration-001` and `iteration-002` | Old domain and recipient-resolution changes | Current main has the corresponding domain and financial recipient infrastructure; no blind cherry-pick. |
| `feature/tools-finance-entry-20261209` | Older workspace entry and financial-core changes | Main has newer workspace integration; no merge justified. |

PR #99 (bank deposit and loan API) is merged. PR #98 (Telegram-style channel publication settings) is open and GitHub reports it as non-mergeable; it must not be merged until its base/head conflict is resolved and CI is verified.

## Financial implementation inventory

Current main contains:

- Exact integer minor-unit money arithmetic and currency precision handling.
- Double-entry financial journal invariants.
- Ledger-backed wallet accounts, transfers and holds.
- Currency catalogue and exchange order-book infrastructure.
- Banking directory, bank roles and bank product catalogue.
- Banking service and Supabase repository adapters for deposit and loan contract operations.
- Staged deposit/loan contract SQL and disposable PostgreSQL lifecycle/concurrency fixtures.
- Central-bank policy domain, service, repository and staged SQL.
- Channel equity/bond issuance and matching/settlement application code, with migration intentionally outside executable production migrations.
- RIM Market application/domain/repository work with a staged migration and an explicit activation guard.

The main production migration history, as recorded by the 2026-12-20 live audit, has 220 applied migrations against 221 repository migration sources. The pending repository migration is the bidirectional Telegram channel bridge. The staged bank contracts, central-bank policy, channel securities and RIM Market SQL are not production migrations.

## Live Supabase advisor findings

The connected messenger project was inspected read-only. Current advisor output includes:

| Finding | Count | Interpretation |
|---|---:|---|
| Authenticated-executable public `SECURITY DEFINER` functions | 105 | Requires per-function classification; not all findings are vulnerabilities. |
| Leaked-password protection disabled | 1 | Auth configuration hardening remains outstanding. |
| Extension in public (`pg_net`) | 1 | Requires dependency inventory before moving the extension. |
| Multiple permissive SELECT policy groups | 2 | Review and consolidate only if semantics are preserved. |
| RLS enabled without policies | 90 | Many are private/RPC-only; confirm grants and intended access rather than adding broad policies. |
| Unindexed foreign keys | 25 | Measure hot paths and add targeted indexes. |
| Unused indexes | 259 | Do not drop based only on advisor output; collect representative workload evidence. |

The broad SECURITY DEFINER warning is not a justification for blanket revocation. Every function must be classified by caller, authorization checks, search_path, data returned, and whether it is an intentional RPC or an internal helper. Supabase's RLS and function security guidance was consulted.

## Risk and implementation decisions

1. **Do not promote staged financial SQL to production automatically.** The current staged-only boundary is intentional and must be preserved until live-schema equivalence, grants, RLS, rollback and operational recovery have been reviewed.
2. **Do not merge divergent finance branches wholesale.** Main already contains much of their implementation through later commits and merged PRs.
3. **Do not bulk-revoke SECURITY DEFINER grants.** That could break legitimate authenticated RPCs. Build a function-by-function inventory and apply least-privilege changes in separately tested migrations.
4. **Do not enable leaked-password protection without an authorized Auth configuration change and sign-in/recovery regression checks.**
5. **Do not activate marketplace checkout or securities settlement against live users until the documented buyer-protection, coupon/maturity and production-schema gaps are closed.**

## Next engineering work

- Produce a complete SECURITY DEFINER inventory from live function definitions and repository migrations, classifying public API functions versus internal helpers.
- Add a narrowly scoped regression suite for exposed financial RPC grants, pinned search_path, auth.uid() enforcement and actor/role boundaries.
- Recheck bank contract idempotency and concurrent account-lock behaviour in the disposable PostgreSQL 17 integration workflow.
- Review central-bank reserve constraints against bank loan disbursement and ledger semantics before any activation.
- Reconcile production migration history with all executable SQL sources before considering deployment.
- Inspect the remaining non-finance branch families and all PRs in a separate full-repository comparison pass.

## Verification boundary

The three listed GitHub Actions workflows passed for the inspected main head. This audit did not execute a local npm build or test run, did not run a production database migration, and did not deploy application or Edge Function code. The document is an evidence snapshot, not a production-readiness certification.
