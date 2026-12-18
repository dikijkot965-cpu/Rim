# RIM repository branch and PR audit — 2026-12-18

## Scope and limits

Repository: `dikijkot965-cpu/Rim`  
Default branch: `main`  
Main HEAD at the branch-comparison snapshot (before this audit file was committed): `102f3deaeb9db2ad93f4a1d288b8bef98415a9c6`

This audit inventoried all 103 branch refs returned by GitHub (100 on page 1 and 3 on page 2) and all 96 pull requests. Comparative diffs were prioritized for open PRs, recent implementation branches, E2E/security candidates, music, finance, and the production-readiness branch. **This is not a claim that every one of the 103 branch tips received a complete file-by-file semantic review.** Remaining branch comparisons are explicitly left open below.

## Repository inventory

| Object | Observed |
|---|---:|
| Branch refs | 103 |
| Pull requests | 96 |
| Merged PRs | 69 |
| Closed, unmerged PRs | 25 |
| Open PRs | 2 |
| Published releases | 33 |
| Latest published release | `v4.1.8-iteration.242` (2026-12-16) |

The GitHub connector did not return the tags endpoint, so the tag-ref inventory itself remains unverified. Release objects were retrieved successfully.

Branch families include E2E audit/fix/security, finance iterations, Telegram, mobile navigation, RIN, music storage, Zlydya, release candidates, imports, performance, quality, security, docs and operations.

## Open PRs — do not merge wholesale

| PR | Branch | Compare to main | Decision |
|---|---|---:|---|
| #93 — mobile navigation/composer | `fix/mobile-chat-navigation-20261216` | 54 ahead / 679 behind | Keep open for targeted review only. The branch is highly divergent and includes unrelated RIN worker and application changes. Do not merge the branch as a unit. |
| #88 — banking/financial contracts | `finance/iteration-242-operational-banking` | 180 ahead / 1,099 behind | Keep open for targeted review only. The branch predates substantial mainline changes and contains staged SQL and service changes. Do not merge wholesale. |

## Recent and high-value branch comparisons

| Branch | Ahead / behind main | Findings | Decision |
|---|---:|---|---|
| `release/production-readiness-20261217` | 12 / 250 | Contains production-readiness and security inventory work, but is based on a much older mainline. | Do not merge wholesale; evidence was reconciled into the current readiness document after live verification. |
| `finance/iteration-246-channel-assets-marketplace` | 89 / 260 | Contains channel securities/marketplace work and an 807-line migration in `supabase/archive/unapplied/`. Related PR #95 is already merged. | Do not replay archived SQL or merge the stale branch. Check current main and live migration ledger before any future schema work. |
| `fix/music-cloud-share-authenticated-download` | 7 / 1,398 | Small local-music and security-test changes on a very old base. | No cherry-pick; first revalidate each behavior against current music implementation and provider permissions. |
| `fix/e2e-direct-stable-message-id-contract` | 2 / 1,643 | Two small changes in Signal runtime/tests on an old base. | No cherry-pick; current E2E runtime and tests must be compared directly before considering any change. |
| `feat/telegram-settings-rin-access-ux-20261217` | Not retained in this compare summary | PR #96 is closed without merge. Main already contains newer Telegram Bridge hardening; the deployed bridge was aligned to main in this session. | Do not merge the closed PR. Reuse only independently verified changes if a current gap is found. |

PR #94 (build/forwarding hardening) and PR #95 (finance/channel market foundation) are merged. Their merge status does not make their old topic branches suitable for a later wholesale merge.

## Work performed from this audit

- No branch was merged, rebased, force-pushed, or deleted.
- No pull request was created.
- All repository changes in this session were committed directly to `main`, as requested.
- The production Telegram Bridge and RIM ID functions were deployed from the exact current `main` sources and verified byte-for-byte; see `docs/PRODUCTION_READINESS.md`.
- The README migration snapshot was reconciled to the live 197/197 migration ledger.

## Remaining work

1. Complete semantic diff review of the remaining 103-branch inventory, starting with E2E security/device-link branches and current mobile/finance feature branches.
2. Retrieve and verify Git tag refs separately; the release list is not a substitute for a complete tag inventory.
3. Reconcile any remaining source/deployment drift across the other eight active Edge Functions with `verify_jwt=true`.
4. Keep open PRs #88 and #93 out of main until individual changes are rebased/revalidated against current main and their tests pass.
5. Keep release status NO-GO until the live acceptance gates in `docs/PRODUCTION_READINESS.md` are satisfied.


## Supplemental ref comparison against main — 2026-12-18

Baseline main HEAD: `4a301afa479188b738e8287643a13ea08564bf72`.

- Re-ran GitHub compare for all 102 non-main branch refs (103 refs total including `main`). This is a complete ref-level ancestry/file-stat comparison, not a semantic line-by-line review of every file on every branch.
- No branch was merged, rebased, force-pushed or deleted during this comparison. Direct-main development remains unchanged.
- `release/production-readiness-20261217` is 12 commits ahead and 274 behind this main baseline; it is not safe to merge wholesale.
- Open PR #93 / `fix/mobile-chat-navigation-20261216` is 54 commits ahead and 699 behind; it contains unrelated application and RIN changes and remains a targeted-review candidate only.
- Open PR #88 / `finance/iteration-242-operational-banking` is 180 commits ahead and 1,119 behind; its staged finance work must not be merged as a unit.
- E2E/security branches contain historical work ranging from small test/documentation deltas to 183 ahead, but are generally 1,600+ commits behind. The corresponding protections and device-link work must be checked against current main contracts before any cherry-pick.
- Closed PR #96 is unmerged, but its material Telegram webhook idempotency, `retry_after`, and actionable channel-admin error handling are already present in current main's `supabase/functions/telegram-channel-bridge/index.ts` and `src/application/channel-settings-controller.js`; no PR cherry-pick is required.
- PR #94's forwarding rollback work is present on main. A new review of that implementation found one remaining edge case: a Supabase DELETE can return no error while affecting zero rows. The forwarding service previously treated that as a successful rollback and could delete copied files while leaving the partial message. The current session adds explicit returned-row confirmation and regression coverage.
- PR #95 remains merged; the old finance branch is not replayed. Its staged migration is not promoted to production by this audit.
