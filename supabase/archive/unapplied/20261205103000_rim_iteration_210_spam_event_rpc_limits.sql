-- RIM Iteration 210 — staged spam-event RPC resource bounds.
-- STATUS: UNAPPLIED. Keep under supabase/archive/unapplied/ until isolated-branch validation.
-- The existing authenticated RPC accepts arbitrary-size JSONB and has no per-user write limit.

create or replace function public.app_record_spam_event(
  p_event_type text,
  p_metadata jsonb default '{}'::jsonb
)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_actor uuid := auth.uid();
  v_metadata jsonb := coalesce(p_metadata, '{}'::jsonb);
  v_recent bigint;
begin
  if v_actor is null then
    raise exception 'Необходима авторизация' using errcode = '28000';
  end if;

  if p_event_type is null
     or pg_catalog.length(pg_catalog.btrim(p_event_type)) not between 1 and 80 then
    raise exception 'Недопустимый тип события' using errcode = '22023';
  end if;

  if pg_catalog.pg_column_size(v_metadata) > 4096 then
    raise exception 'Метаданные события превышают допустимый размер' using errcode = '22023';
  end if;

  -- Serialize per-user checks so parallel RPC calls cannot all pass the same quota.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(v_actor::text, 0)
  );

  select count(*)
    into v_recent
  from public.spam_events e
  where e.user_id = v_actor
    and e.created_at > pg_catalog.statement_timestamp() - interval '1 minute';

  if v_recent >= 60 then
    raise exception 'Превышен лимит событий безопасности' using errcode = 'P0001';
  end if;

  insert into public.spam_events(user_id, event_type, metadata)
  values (v_actor, pg_catalog.btrim(p_event_type), v_metadata);
end;
$function$;
