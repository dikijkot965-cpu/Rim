-- Consolidate equivalent E2E diagnostics SELECT policies.
-- Preserve the existing visibility union: owner can read own diagnostics;
-- superadmins can read all diagnostics. One permissive policy avoids repeated
-- policy evaluation without changing the authorization predicate.

drop policy if exists rim_e2e_diagnostics_read_self on public.rim_e2e_diagnostics;
drop policy if exists rim_e2e_diagnostics_read_superadmin on public.rim_e2e_diagnostics;

create policy rim_e2e_diagnostics_read_access
  on public.rim_e2e_diagnostics
  for select
  to authenticated
  using (
    user_id = (select auth.uid())
    or exists (
      select 1
      from public.app_user_roles r
      where r.user_id = (select auth.uid())
        and r.role = 'superadmin'
    )
  );
