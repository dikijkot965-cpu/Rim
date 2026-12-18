# RIM Bot Runtime (isolated-vm)

This service is the separate execution plane for user-authored bot JavaScript. It is intentionally not embedded in the browser app, Supabase Edge Functions, or the main RIM Worker.

## What it does

- Polls `rim_bots`, `rim_bot_runtime_state`, `rim_bot_projects`, `rim_bot_project_files`, and the leased `rim_bot_updates` queue using a server-side Supabase service key.
- Rotates through active bots in bounded pages so bots beyond the first batch are not starved.
- Claims each running bot through an atomic heartbeat lease; a second runtime instance cannot process the same bot while its lease is fresh.
- Runs each bot's `entry_file` in a persistent `isolated-vm` isolate.
- Tracks asynchronous bridge calls (`sendMessage`, `setMyCommands`) and drains them before acknowledging an update, so a handler that starts a bridge operation without awaiting it cannot silently lose that side effect at acknowledgement.
- Exposes only the `RIM` facade to untrusted code: `RIM.onMessage(handler)`, `RIM.sendMessage(chatId,text)`, `RIM.setMyCommands(commands)`, and `RIM.log(...values)`.
- Does not expose Node.js globals, `require`, `process`, environment variables, the Supabase key, unrestricted `fetch`, or filesystem access to bot code.
- Enforces per-isolate memory, source-size, payload-size and execution-time limits. Failed updates use bounded exponential retries and move to a dead-letter state after five attempts. The Docker container is read-only, non-root, drops Linux capabilities, and has an overall memory/CPU/PID budget.
- Rejects bot sends to E2E-required, pending, or secret conversations; message capture also excludes those scopes.

## Deployment

A persistent execution process is required. Supabase Edge Functions and Cloudflare Pages do not provide a safe general-purpose `eval` sandbox for arbitrary customer JavaScript. This runtime therefore needs a server/container host. No hosting provider has been purchased or provisioned by this change.

1. Install Docker Engine + Docker Compose on a server you control.
2. Copy this `bot-runtime/` directory to that server.
3. `cp .env.example .env` and fill in `SUPABASE_URL` and the project's **service_role** key. The service key must remain on this server and must never be placed in the browser, bot source code, GitHub, or a public file.
4. Generate a long random `RIM_RUNTIME_SHARED_SECRET` (for example, 32 random bytes encoded as hex). It is used only for the runtime admin endpoint.
5. Run `docker compose up -d --build`.
6. Check `GET /health` for process liveness and `GET /ready` for a recent successful database poll. Docker Compose marks the container healthy only when readiness succeeds. Do not expose the admin endpoint publicly without a reverse proxy and access controls.
7. In RIM, open Tools → Bots, open a bot project, save `index.js`, then press Run. The desired state is written through `rim_bot_request_runtime`; the runtime should report `actual_state=running` and update `heartbeat_at`.

## Bot source contract

```js
RIM.onMessage(async update => {
  const message = update.message;
  if (!message) return;
  if (message.text === '/start') {
    await RIM.sendMessage(message.chat_id, 'Привет из РИМ!');
  }
});
```

`sendMessage` is limited to 30 sends per minute per bot and only succeeds if the bot account is a member of the target conversation. `setMyCommands` stores the bot command list. Bot source cannot import npm packages or call arbitrary network destinations in this first runtime version; this is deliberate least privilege, not an accidental limitation.

## Operational limits

- One runtime instance processes up to 8 active bots per poll by default; the cursor rotates fairly. Increase `RIM_RUNTIME_BOTS_PER_TICK` only after measuring database and CPU capacity.
- Bot update delivery is at-least-once. A claimed update has a 90-second lease; expired claims can be recovered by another runtime instance. Handler failures retry with exponential backoff and are dead-lettered after five attempts. Successful handler side effects can be repeated if the worker crashes before acknowledgement, so handlers must be idempotent.
- Runtime leases coordinate multiple instances. `/health` is a liveness check; `/ready` returns 200 only after a recent successful polling cycle and 503 when database polling becomes stale. Docker Compose uses `/ready` for container health. On `SIGINT`, `SIGTERM` or authenticated `/admin/stop`, the runtime stops new polls, closes HTTP intake, waits up to 10 seconds for the active database/queue tick, then disposes isolates. HTTP connections are drained for up to 5 seconds. If the tick exceeds its shutdown window, the process exits and any unacknowledged claimed updates are recovered after their lease expires (at-least-once delivery). A production deployment still needs external monitoring, capacity testing, backups and a tested recovery procedure.
- Persistent JavaScript heap state survives between updates while the runtime process remains alive; it is lost on restart. Bots should store durable state in their own future bot storage API, not rely on in-memory variables.
- This is a first operational runner, not a complete Telegram-compatible bot platform. Webhooks, inline keyboards, callback queries, file APIs, bot web apps, package dependencies, secret vault, per-bot database, and billing/quotas remain future work.
- The runtime host is **not deployed by this repository change**. Provision a dedicated host and test the container before exposing it to public users. `isolated-vm` is a security boundary component, but no sandbox should be treated as immune to native runtime vulnerabilities.
