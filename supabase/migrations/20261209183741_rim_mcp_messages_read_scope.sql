-- Idempotent replay of the MCP messages:read scope constraint.
-- RIM MCP messages:read scope.
-- Explicit opt-in for ordinary, non-secret, non-E2E message-body reads.
-- The Edge Function independently enforces membership and excludes encrypted rows.
begin;

alter table public.rim_mcp_connections
  drop constraint if exists rim_mcp_connections_scopes_check;

alter table public.rim_mcp_connections
  add constraint rim_mcp_connections_scopes_check
  check (
    cardinality(scopes) between 1 and 5
    and scopes <@ array[
      'identity:read',
      'conversations:metadata:read',
      'messages:read',
      'finance:read',
      'exchange:read'
    ]::text[]
  );

commit;
