-- Iteration 192: remove a legacy permissive policy that bypassed the
-- self-target restriction in user_reports_insert_own.
drop policy if exists reports_create_own on public.user_reports;
