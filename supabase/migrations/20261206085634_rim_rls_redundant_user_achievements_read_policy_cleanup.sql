-- The explicit SELECT policy is a strict subset of the existing public-read
-- policy and adds no rows. Keep the admin ALL policy and restrictive seed gate.
drop policy if exists user_achievements_read on public.user_achievements;
