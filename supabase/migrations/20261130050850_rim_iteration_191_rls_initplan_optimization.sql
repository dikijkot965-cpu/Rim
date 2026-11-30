-- Optimizes RLS policy evaluation without changing authorization semantics.
-- Supabase production migration: 20261130050850_rim_iteration_191_rls_initplan_optimization

alter policy "Users manage own private profile details"
  on public.profile_private_details
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

alter policy conversations_group_creator_insert
  on public.conversations
  with check (
    type = 'group'
    and created_by = (select auth.uid())
  );

alter policy conversations_group_creator_read
  on public.conversations
  using (
    type = 'group'
    and created_by = (select auth.uid())
  );
