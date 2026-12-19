# RIM security audit laboratory

The Security Audit Lab is separate from generic system diagnostics and the Signal E2E live lab. It runs a read-only PostgreSQL security-posture snapshot and stores a durable report in `public.rim_security_audit_runs`.

It does not execute exploit payloads, mutate application data, attempt privilege escalation, read chat content, or access E2E keys. A previous browser-only attack session cannot be reconstructed if it was never persisted; this lab records future audit runs.

## Checks
The service-role-only `public.rim_security_lab_snapshot()` RPC returns aggregate catalog findings:
- SECURITY DEFINER functions executable by `anon`.
- SECURITY DEFINER functions without a pinned `search_path`.
- Public tables with API write grants but no RLS.
- RLS-enabled tables with API grants but no policies.
- SECURITY DEFINER functions executable by `authenticated` (review inventory, not a confirmed vulnerability count).
- Extensions installed in `public`.
- Public sequences with API USAGE/UPDATE grants.
- Total SECURITY DEFINER functions and RLS-enabled public tables.

No table rows, message bodies, ciphertext, user identifiers, passwords, tokens or private keys are returned by the snapshot.

## Authorization and persistence
- Edge Function: `rim-security-lab`, JWT verification enabled.
- Only the configured RIM owner or a `superadmin` may run or list audits.
- The service-role Edge Function invokes the fixed catalog snapshot RPC and inserts the result.
- Audit history has RLS enabled. Authenticated users receive read access only through the superadmin policy; clients cannot insert or modify audit rows. The persisted row contains both aggregate summary and the full bounded check list; the Imperial Panel history view expands the saved checks.
- Every run returns a persisted run ID. A failed insert is a failed run.

## E2E live-lab event records
The E2E live lab records `lab_test_started`, `lab_test_sent`, `lab_test_received`, and `lab_test_failed` in `rim_e2e_diagnostics`. For these events, metadata is allow-listed to the random `runId` and `scopeType`; `conversation_id` is null. The diagnostic row still contains the authenticated `user_id` for ownership, numeric device slot, event/status, technical code, latency and protocol. It does not store peer UUIDs, conversation UUIDs, recipient IDs, synthetic text, message bodies, ciphertext, keys or tokens.

The app-level E2E receive pipeline accepts only the exact `RIM_E2E_LAB_TEST:<run-id>:<scope>` marker and records `lab_test_received` after successful decryption and local message acceptance, even when the temporary lab panel is closed. The panel only displays the result and listens for a separate persistence acknowledgement. Ordinary incoming E2E messages do not produce false-positive test results or appear in the lab panel. The Imperial Panel groups events by run ID and distinguishes Relay acceptance from recipient-confirmed decryption. Telemetry failure does not block message delivery, but the panel explicitly reports that the result was not durably audited.

## Validation
- Unit/source contract: `tests/security-lab.test.js`, `tests/e2e-live-lab-persistence.test.js`, and `tests/e2e-diagnostics-reporter.test.js`.
- PostgreSQL 17 integration: `tests/sql/security-lab-snapshot.integration.sql`.
- The snapshot is not a full penetration test, Android hardware acceptance, or independent cryptographic audit.


## Verified production baseline — 2026-12-19

The first durable production snapshot is stored as run `47c11a63-d097-410d-b48b-7992f1208934` (status `warning`; 9 checks, 6 passed, 3 warnings, 0 errors).

Verified catalogue posture:
- 212 public tables; all 212 have RLS enabled.
- 0 public API DML tables without RLS.
- 0 RLS-enabled tables with API grants but no policies.
- 0 `SECURITY DEFINER` functions executable by `anon`.
- 0 `SECURITY DEFINER` functions missing a pinned `search_path`.
- 105 `SECURITY DEFINER` functions are executable by `authenticated`; this is an inventory requiring review, not a vulnerability count. Source inspection found two without an obvious auth guard: `rim_bank_list()` and `rim_exchange_list_markets()`. Both are stable, read-only catalogue functions returning active bank/product counts or public market metadata.
- One extension, `pg_net`, is installed in `public`; do not move it without checking its scheduled HTTP dependencies.
- 24 public sequences grant `USAGE` to `authenticated`; none grant sequence access to `anon`, and none grant `UPDATE` to `authenticated`. This is consistent with generated-ID inserts, but remains a least-privilege review item.
- 73 RLS-enabled tables have no policies, but none has client-role table grants; these are not client-accessible through the API.

No pre-existing persisted attack-test report was found in the prior security/audit tables. The run above is the first confirmed saved baseline, not a reconstruction of an earlier browser attack session.
