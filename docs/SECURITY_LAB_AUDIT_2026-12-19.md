# RIM diagnostics and security audit snapshot — 2026-12-19

## Scope

Read-only review of the production Supabase project used by the RIM Messenger, PostgreSQL 17.11. No exploit payloads, destructive tests, data changes, privilege changes, or E2E key changes were performed.

## E2E telemetry

- `public.rim_e2e_diagnostics`: 102 rows at inspection time.
- The latest recorded startup attempts include repeated `incoming_start_failed`, `initialize_failed`, and `E2E_RUNTIME_START` errors.
- The latest error cluster was recorded on 2026-12-16 through 2026-12-19.
- The affected account has one active, registered primary web device (device slot 1), last seen 2026-12-10, with published EC and KEM prekeys. The server-side device record is not revoked.
- The browser-local Signal identity cannot be inspected from the database. Do not remove or re-register the server device to work around a missing local identity; secure device recovery/linking is required.
- The diagnostics metadata currently records phase and error name but often lacks a stable error code. It does not record plaintext, ciphertext, private keys, or tokens.

## Existing system diagnostics laboratory

- Edge Function: `rim-auto-lab`, deployed and configured with JWT verification.
- Durable result table: `public.rim_system_diagnostics_runs`.
- Historical result rows: 0.
- Function invocations in the inspected 24-hour log window: 0.
- The function was not wired to an admin-panel action in the inspected mainline source.
- The authorization parser contained an over-escaped Bearer-token regular expression; the corrected parser is `/^Bearer\\s+/i`.
- Its checks are limited to read-only table availability/counts and Zladen identity/profile consistency. This is not a penetration-testing or vulnerability-exploitation harness.

## Current database security posture

| Check | Result |
|---|---:|
| Public SECURITY DEFINER functions | 192 |
| SECURITY DEFINER executable by anon | 0 |
| SECURITY DEFINER executable by authenticated | 105 |
| SECURITY DEFINER without pinned search_path | 0 |
| RLS-enabled tables without policies and with API DML grants | 0 |
| Public tables with API DML grants but RLS disabled | 0 |

The 105 authenticated-executable SECURITY DEFINER functions are a review inventory, not 105 confirmed vulnerabilities. Each function still needs authorization and data-scope review.

Supabase security advisors report:
- Leaked-password protection is disabled.
- `pg_net` is installed in the public schema.
- The authenticated SECURITY DEFINER inventory contains 105 functions requiring function-by-function review.

No critical-severity Supabase security findings were returned by the current security check.

## Audit limitations

No historical penetration-test run or attack result was found in the diagnostics run table or the deployed auto-lab invocation logs for the inspected 24-hour window. The current review is a fresh read-only security posture snapshot; it cannot reconstruct a prior browser-only attack session whose results were never persisted.

## Corrective implementation

- Fix the Bearer token parser.
- Treat failed persistence as a failed diagnostics run rather than returning an apparently successful result.
- Add an owner-only admin-panel entry point that confirms the persisted run ID.
- Keep this system diagnostics lab explicitly separate from penetration testing and from the E2E cryptographic test lab.


## Follow-up production verification — 2026-12-19

- Production migration `20261219191823_rim_security_audit_lab_and_e2e_lab_events` is applied; the live ledger reports 215 applied versions and exact parity with the 215 local migration sources. The broad `db push` gate remains disabled.
- Edge Function `rim-security-lab` is ACTIVE with JWT verification enabled (deployed version 1 at inspection time).
- One durable security-posture audit run is present: status `warning`, 9 checks total, 6 passed, 3 warnings, 0 errors. The warnings are: 105 authenticated-executable SECURITY DEFINER functions (review inventory, not 105 confirmed vulnerabilities), 1 extension in `public`, and 24 public sequences with API grants.
- The full check list is persisted in the audit row's `checks` JSONB column. The Imperial Panel history view now renders those saved checks rather than only the aggregate counts.
- `rim_e2e_diagnostics` contains 102 rows, 50 error-status rows and no `lab_test_*` events at inspection time. The latest stored event was 2026-12-19 08:12:56 UTC. This does not prove a live lab test failed; it means no durable live-lab run was present in the database snapshot.
- The deployed `rim-security-lab` v1 CORS allow-list omitted Supabase's `x-client-info` header. The repository implementation now uses the SDK-managed `corsHeaders`; deployment of that source correction is tracked separately from the already-applied database migration.
- E2E live-lab telemetry now stores only `runId` and `scopeType` in lab metadata and omits the conversation UUID. The UI distinguishes Relay/decryption success from diagnostic persistence success.
