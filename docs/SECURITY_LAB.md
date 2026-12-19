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
