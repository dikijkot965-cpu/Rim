-- Defense in depth for the transaction-scoped E2E activation capability.
-- Client roles receive no direct table access; trusted SECURITY DEFINER flows
-- continue to operate as the postgres owner, which has BYPASSRLS.
ALTER TABLE private.rim_e2e_activation_context ENABLE ROW LEVEL SECURITY;

REVOKE ALL PRIVILEGES ON TABLE private.rim_e2e_activation_context
  FROM PUBLIC, anon, authenticated;

COMMENT ON TABLE private.rim_e2e_activation_context IS
  'Internal transaction-scoped E2E activation capability context. Direct client access is intentionally denied; only trusted SECURITY DEFINER flows may read or write it.';
