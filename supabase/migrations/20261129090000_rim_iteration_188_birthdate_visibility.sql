alter table public.profile_private_details
  add column if not exists birth_date_visibility text not null default 'private';

alter table public.profile_private_details
  drop constraint if exists profile_private_details_birth_date_visibility_check;

alter table public.profile_private_details
  add constraint profile_private_details_birth_date_visibility_check
  check (birth_date_visibility in ('private', 'contacts', 'public'));

drop policy if exists "Users read visible birth dates" on public.profile_private_details;
create policy "Users read visible birth dates"
on public.profile_private_details
for select to authenticated
using (
  user_id = (select auth.uid())
  or birth_date_visibility = 'public'
  or (
    birth_date_visibility = 'contacts'
    and exists (
      select 1
      from public.conversation_members mine
      join public.conversation_members peer on peer.conversation_id = mine.conversation_id
      join public.conversations conversation on conversation.id = mine.conversation_id
      where mine.user_id = (select auth.uid())
        and peer.user_id = profile_private_details.user_id
        and conversation.type = 'direct'
    )
  )
);

create or replace function public.rim_get_profile_birthday(p_user_id uuid)
returns date
language sql
stable
security invoker
set search_path = public, pg_temp
as $$
  select details.birth_date
  from public.profile_private_details details
  where details.user_id = p_user_id
    and auth.uid() is not null
    and (
      details.user_id = auth.uid()
      or details.birth_date_visibility = 'public'
      or (
        details.birth_date_visibility = 'contacts'
        and exists (
          select 1
          from public.conversation_members mine
          join public.conversation_members peer
            on peer.conversation_id = mine.conversation_id
          join public.conversations conversation
            on conversation.id = mine.conversation_id
          where mine.user_id = auth.uid()
            and peer.user_id = p_user_id
            and conversation.type = 'direct'
        )
      )
    )
  limit 1;
$$;

revoke all on function public.rim_get_profile_birthday(uuid) from public, anon;
grant execute on function public.rim_get_profile_birthday(uuid) to authenticated;

comment on function public.rim_get_profile_birthday(uuid) is
  'Returns a birth date through caller permissions; profile_private_details RLS enforces owner, contacts or public visibility.';
