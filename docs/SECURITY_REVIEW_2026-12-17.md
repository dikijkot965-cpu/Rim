# Production security review — 2026-12-17

## Scope and evidence

This review queried the connected production PostgreSQL catalog and Supabase advisors on 2026-12-17. It did not alter application data or execute schema changes during the audit.

## Verified database posture

| Check | Production result |
|---|---:|
| Public SECURITY DEFINER functions | 185 |
| SECURITY DEFINER functions executable by authenticated | 103 |
| SECURITY DEFINER functions executable by anon | 0 |
| SECURITY DEFINER functions without an explicit pinned search_path | 0 |
| RLS-enabled tables without policies (advisor) | 89 |
| Those no-policy tables with anon/authenticated table privileges | 0 |
| Multiple permissive policy warnings | 0 (after migration 20261217122905) |
| Production migrations applied | 190 |
| Repository migration sources | 190 |
| Exact migration-version matches | 190 |

The 103 authenticated-executable SECURITY DEFINER functions are a review inventory, not 103 confirmed vulnerabilities. They require function-specific authorization review. The zero-anon and pinned-search-path results are separate controls and do not replace that review.

RLS-enabled tables with no policies are not automatically exposed: the live privilege query found no anon/authenticated SELECT, INSERT, UPDATE or DELETE grants on those tables. Keep this invariant covered when adding future tables or grants.

## Corrective change

The only multiple-permissive-policy warning was on `public.rim_e2e_diagnostics`:

- `rim_e2e_diagnostics_read_self`: authenticated users can read rows where `user_id = auth.uid()`.
- `rim_e2e_diagnostics_read_superadmin`: authenticated superadmins can read diagnostics.

Migration `20261217122905_rim_e2e_diagnostics_read_policy_consolidation.sql` replaces these two permissive SELECT policies with one equivalent policy using the same self-read OR superadmin predicate. It does not change INSERT policy behavior, table grants, RLS enablement, data, or function privileges.

## Remaining security work

1. Review the 103 authenticated-executable SECURITY DEFINER functions in batches, recording caller identity checks and data scope for each.
2. Enable leaked-password protection through supported Supabase Auth project settings; it remains disabled in the observed project configuration.
3. Resolve the single extension-in-public advisor warning through a tested extension relocation plan, not an unreviewed schema move.
4. Coordinate the remaining `supabase_admin` default-ACL ownership records through supported platform administration.
5. Complete live two-account E2E, linked Telegram bot, and physical Android acceptance. CI simulations are not production user acceptance.

## Validation

The migration has a static contract test. The migration was applied to production as version `20261217122905`; the live catalog shows exactly one SELECT policy preserving self-read OR superadmin access, and the Supabase performance advisor now reports zero multiple-permissive-policy warnings. CI rerun is still required after the repository filename was reconciled to the production version.
