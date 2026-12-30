# RIM custom bot runtime — operations

## Trust boundary

The runtime executes user-authored JavaScript in `isolated-vm`. It is a separate process, not a browser feature, SQL trigger, Supabase Edge Function or Cloudflare Pages Worker. Bot source receives only the frozen `RIM` facade. It does not receive Node globals, filesystem access, arbitrary network access, the service key or environment variables.

The host must be treated as an execution boundary. Keep the Supabase service-role key and runtime shared secret on the host only. Bind the container's admin port to loopback, use a private reverse proxy/VPN for operational access, and do not expose `/admin/stop` publicly.

## Queue semantics

- A worker claims a running bot using a compare-and-set heartbeat lease.
- `/health` reports process liveness only; `/ready` reports whether a successful database polling cycle completed within the readiness window. Container health is tied to `/ready`, not merely to an open TCP port.
- Active bot IDs are traversed in bounded, rotating keyset pages; the first batch does not monopolize every poll.
- Updates are claimed transactionally with `FOR UPDATE SKIP LOCKED` and a 90-second lease.
- A successful handler is acknowledged. A failed handler is retried with exponential backoff and moved to a dead-letter state after five attempts.
- Delivery is at-least-once. A worker can finish a side effect and crash before acknowledgement; user handlers must be idempotent.
- Inspect `rim_bot_runtime_logs` and `rim_bot_updates.dead_lettered_at` during operational incidents. Do not delete unprocessed queue rows to clear an alert.

## Privacy and resource limits

- Bots cannot send to or receive captured messages from E2E pending/required scopes or secret conversations.
- Serialized update payloads and entry files are capped at 256 KiB.
- Each isolate has a bounded memory limit and execution timeout. Container limits remain enabled.
- No npm package installation, arbitrary outbound fetch, filesystem access, or per-bot secret vault is exposed to user code.

## Provisioning checklist

1. Provision a dedicated, patched Linux host with Docker Engine and Compose.
2. Copy this directory to the host and create `.env` from `.env.example`.
3. Supply the project's service-role key and a new random runtime shared secret through the host's secret manager. Never place either value in GitHub or RIM client settings.
4. Build and start with `docker compose up -d --build`.
5. Confirm `GET /health` (process liveness) and `GET /ready` (recent successful database polling) through the trusted local path. `/ready` returns HTTP 503 until the first successful poll and if polling becomes stale; Compose uses it as the container healthcheck.
6. In RIM Tools → Bots, create a bot project, save its entry file, and request Run.
7. Verify `actual_state=running`, fresh `heartbeat_at`, queue acknowledgement and expected logs.
8. Test restart recovery, expired leases, retry/dead-letter behavior and two-instance contention before allowing public use.

## Current release boundary

This repository contains the runtime source and tests, not a provisioned host. Production deployment, monitoring, backups, incident response, multi-instance load tests and real user acceptance remain outstanding.

## Production queue snapshot — 2026-12-30

A read-only check of the connected production project on 2026-12-30 found:

- 1 active custom bot.
- 24 queued message updates; all 24 remain unconsumed.
- 0 dead-lettered updates and 0 active update leases.
- Maximum attempt_count is 0, so these rows have not been claimed by the leased runtime.
- 0 rows in rim_bot_runtime_state; no bot has an active runtime request/lease row.
- The oldest queued update was created on 2026-11-27.

This is an operational availability gap, not evidence that the queue worker is retrying and failing. The database queue and lease RPCs exist, but the dedicated isolated-vm runtime host is not provisioned. Do not mark the queued rows consumed, delete them, or set a runtime state to running as a workaround.

### Recovery procedure

1. Provision the dedicated Linux/Docker host described above and inject the service-role key and runtime shared secret through its secret manager. Do not put either secret in GitHub or client settings.
2. Start the runtime and verify /ready succeeds after a successful database poll.
3. In RIM, an authorized bot owner explicitly requests Run. Confirm that rim_bot_runtime_state now has a desired_state=running row and a fresh runtime heartbeat.
4. Verify one known queued update is claimed and acknowledged, then confirm subsequent updates drain in order. Review runtime logs and dead-letter counts.
5. Keep the queue at-least-once semantics in mind: handlers must be idempotent. Do not replay all pending updates blindly if side effects may already have occurred outside the queue transaction.

Until a runtime host is provisioned and accepted, custom bot message handling remains unavailable even though queued updates are retained.
