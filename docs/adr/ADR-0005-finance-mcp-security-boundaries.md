# ADR-0005: Explicit access boundaries for MCP, banking administration and internal currencies

- **Status:** Accepted
- **Date:** 2026-12-09
- **Scope:** MCP server, financial core, banking directory and wallet UI

## Context

RIM is adding financial and automation capabilities to an existing encrypted messenger. External MCP clients, bank administrators and currency tools must not bypass conversation membership, E2E protections or private financial schemas.

## Decisions

### 1. MCP message-body access is a separate permission

- Add messages:read independently from conversation metadata, finance and exchange scopes.
- A message read is allowed only when the token owner is a member of the requested conversation.
- The conversation must have is_secret=false and e2e_mode=off.
- Message rows with non-null encryption_version or encrypted_payload are excluded.
- Reads are bounded to 50 messages and are audited by the existing MCP request logger.
- No message-send tool is exposed. MCP never receives Signal keys or server-side E2E plaintext.

### 2. Bank review is an admin-only RPC

- The public bank directory remains limited to active banks.
- A separate SECURITY DEFINER RPC lists all bank statuses only after an admin/superadmin role check.
- EXECUTE is revoked from anon and public; authenticated users are granted EXECUTE, but the function enforces the administrator role.
- Private banking tables remain inaccessible directly to anon/authenticated clients.
- Bank status changes continue through the existing audited status RPC.

### 3. RIM currencies are closed-loop ledger units

- RUB-RIM is an internal ledger unit, not a real-world bank deposit, external cash balance or redemption claim.
- It is seeded with zero supply; issuance remains an explicit administrator operation.
- Existing LUN ticker references are preserved for compatibility.
- No fixed 1:1 LUN/RUB-RIM conversion is implied or configured by the seed.
- Trading remains disabled until currency policy and internal liquidity are deliberately configured.

## Consequences

- MCP users must opt into message access explicitly; existing connections do not inherit the new scope.
- Bank owners can define products, but products cannot become active until the bank itself is active.
- Currency selection is sourced from the authenticated active-currency catalogue rather than free-form client input.
- Deposit/loan servicing, central-bank policy, FX reference rates and exchange liquidity remain separate follow-up work.

## Verification

- PostgreSQL migration and grant checks passed.
- MCP PostgreSQL 17 integration and Deno type checks passed.
- Bank-admin authorized and unauthorized paths were tested; the status transition test was rolled back, leaving the existing bank unchanged.
- Current main verification run 1877 passed; GitHub Pages deployment run 1553 passed.
