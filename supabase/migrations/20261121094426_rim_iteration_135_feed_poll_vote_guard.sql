-- Recovered 2026-11-30 from Supabase migration history.
-- The production migration is already applied. Executable statements were retained
-- in supabase_migrations.schema_migrations.statements; original comments/formatting
-- were not stored by Supabase and cannot be reconstructed byte-for-byte.
-- Do not manually reapply this file to production.

create or replace function private.rim_feed_validate_poll_vote()
returns trigger language plpgsql set search_path=pg_catalog,public as $$
declare v_multiple boolean; v_closes timestamptz;
begin
 select multiple_choice,closes_at into v_multiple,v_closes from public.rim_feed_post_polls where post_id=new.poll_id;
 if not found then raise exception 'poll_not_found' using errcode='P0002'; end if;
 if v_closes is not null and v_closes<=now() then raise exception 'poll_closed' using errcode='22023'; end if;
 if not v_multiple and exists(select 1 from public.rim_feed_poll_votes v where v.poll_id=new.poll_id and v.user_id=new.user_id and v.id is distinct from new.id) then
  raise exception 'single_choice_poll_already_voted' using errcode='23505';
 end if;
 return new;
end $$;
revoke all on function private.rim_feed_validate_poll_vote() from public,anon,authenticated;
drop trigger if exists rim_feed_poll_vote_validate on public.rim_feed_poll_votes;
create trigger rim_feed_poll_vote_validate before insert or update on public.rim_feed_poll_votes for each row execute function private.rim_feed_validate_poll_vote();
