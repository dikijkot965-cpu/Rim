-- Centralize the Zlydia privacy boundary across every message and membership dispatcher.
-- Existing trigger order, command behavior, permissions and idempotency keys are preserved.
CREATE OR REPLACE FUNCTION private.rim_zladen_scope_is_excluded(p_e2e_mode text, p_is_secret boolean)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
SET search_path TO 'pg_catalog'
AS $function$
  SELECT coalesce(p_e2e_mode, 'off') IN ('pending', 'required')
      OR coalesce(p_is_secret, false);
$function$;

REVOKE ALL ON FUNCTION private.rim_zladen_scope_is_excluded(text, boolean) FROM public, anon, authenticated;
COMMENT ON FUNCTION private.rim_zladen_scope_is_excluded(text, boolean) IS
  'Shared Zlydia privacy boundary: all bot processing is excluded from pending/required E2E scopes and secret conversations.';

CREATE OR REPLACE FUNCTION private.rim_zladen_before_message_controls()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'private'
AS $function$
declare
 v_bot public.rim_system_bot_registry%rowtype; v_group public.conversations%rowtype;
 v_token text; v_command text; v_rest text; v_alias text; v_rank integer:=0;
 v_enabled boolean; v_min_rank integer; v_window integer; v_max integer; v_max_dup integer;
 v_count integer; v_duplicates integer; v_hash text;
begin
 if new.sender_id is null or coalesce(new.body,'')='' then return new; end if;
 select * into v_bot from public.rim_system_bot_registry where bot_key='zladen' and is_active=true;
 if not found or v_bot.bot_user_id is null or new.sender_id=v_bot.bot_user_id then return new; end if;
 select * into v_group from public.conversations where id=new.conversation_id and type='group';
 if not found or private.rim_zladen_scope_is_excluded(v_group.e2e_mode, v_group.is_secret) then return new; end if;
 if not exists(select 1 from public.conversation_members where conversation_id=new.conversation_id and user_id=v_bot.bot_user_id) then return new; end if;

 v_token:=private.rim_zladen_command_token(new.body);
 if v_token !~ '^[/!.]' then return new; end if;
 v_command:=regexp_replace(regexp_replace(v_token,'^[/!.]',''),'@'||coalesce(v_bot.username,'zladen_bot')||'$','');
 v_rest:=private.rim_zladen_command_rest(new.body);

 select command into v_alias from public.rim_zladen_command_aliases where conversation_id=new.conversation_id and alias=v_command;
 if v_alias is not null then
  new.body:='/'||v_alias||case when v_rest<>'' then ' '||v_rest else '' end;
  v_command:=v_alias;
 end if;

 if v_group.created_by=new.sender_id then v_rank:=5;
 elsif exists(select 1 from public.conversation_members where conversation_id=new.conversation_id and user_id=new.sender_id and role in ('owner','admin')) then v_rank:=4;
 else select coalesce(max(rank),0) into v_rank from public.rim_zladen_chat_roles where conversation_id=new.conversation_id and user_id=new.sender_id; end if;

 select enabled,min_rank into v_enabled,v_min_rank from public.rim_zladen_command_permissions
 where conversation_id=new.conversation_id and command=v_command;
 if found and (v_enabled is false or v_rank<coalesce(v_min_rank,0)) then
  insert into public.chat_messages(conversation_id,sender_id,body,client_message_id)
  values(new.conversation_id,v_bot.bot_user_id,'Команда /'||v_command||' недоступна для твоего уровня прав.','zladen-command-denied:'||new.id::text)
  on conflict(sender_id,client_message_id) do nothing;
  return null;
 end if;

 select enabled,window_seconds,max_messages,max_duplicates into v_enabled,v_window,v_max,v_max_dup
 from public.rim_zladen_antispam_settings where conversation_id=new.conversation_id;
 if v_enabled is true then
  v_hash:=md5(lower(regexp_replace(btrim(new.body),'\s+',' ','g')));
  insert into public.rim_zladen_rate_buckets(conversation_id,user_id,window_started_at,message_count,last_body_hash,duplicate_count,updated_at)
  values(new.conversation_id,new.sender_id,now(),1,v_hash,1,now())
  on conflict(conversation_id,user_id) do update set
   window_started_at=case when rim_zladen_rate_buckets.window_started_at < now()-make_interval(secs=>v_window) then now() else rim_zladen_rate_buckets.window_started_at end,
   message_count=case when rim_zladen_rate_buckets.window_started_at < now()-make_interval(secs=>v_window) then 1 else rim_zladen_rate_buckets.message_count+1 end,
   duplicate_count=case when rim_zladen_rate_buckets.window_started_at < now()-make_interval(secs=>v_window) then 1 when rim_zladen_rate_buckets.last_body_hash=excluded.last_body_hash then rim_zladen_rate_buckets.duplicate_count+1 else 1 end,
   last_body_hash=excluded.last_body_hash,updated_at=now()
  returning message_count,duplicate_count into v_count,v_duplicates;
  if v_count>v_max or v_duplicates>v_max_dup then
   insert into public.chat_messages(conversation_id,sender_id,body,client_message_id)
   values(new.conversation_id,v_bot.bot_user_id,'Антиспам: сообщение не принято. Сделай паузу и попробуй позже.','zladen-antispam:'||new.id::text)
   on conflict(sender_id,client_message_id) do nothing;
   return null;
  end if;
 end if;
 return new;
end; $function$;

CREATE OR REPLACE FUNCTION private.rim_zladen_filter_commands()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'private'
AS $function$
declare
  v_bot public.rim_system_bot_registry%rowtype;
  v_group public.conversations%rowtype;
  v_token text;
  v_rest text;
  v_action text;
  v_term text;
  v_rank integer := 0;
  v_reply text;
  v_settings public.rim_zladen_filter_settings%rowtype;
  v_count integer := 0;
begin
  if not private.rim_zladen_is_command(new.body) then return new; end if;
  if new.sender_id is null or coalesce(new.body, '') = '' then return new; end if;
  select * into v_bot from public.rim_system_bot_registry where bot_key='zladen' and is_active=true;
  if not found or v_bot.bot_user_id is null or new.sender_id = v_bot.bot_user_id then return new; end if;
  if not exists(select 1 from public.conversation_members where conversation_id=new.conversation_id and user_id=v_bot.bot_user_id) then return new; end if;
  select * into v_group from public.conversations where id=new.conversation_id;
  if not found or v_group.type <> 'group' or private.rim_zladen_scope_is_excluded(v_group.e2e_mode, v_group.is_secret) then return new; end if;
  v_token := private.rim_zladen_command_token(new.body);
  if regexp_replace(v_token, '^[/!.]', '') <> 'filter' or v_token !~ '^[/!.]' then return new; end if;
  v_rest := private.rim_zladen_command_rest(new.body);
  if v_group.created_by = new.sender_id then v_rank := 5;
  elsif exists(select 1 from public.conversation_members where conversation_id=new.conversation_id and user_id=new.sender_id and role in ('owner','admin')) then v_rank := 4;
  else select coalesce(max(rank),0) into v_rank from public.rim_zladen_chat_roles where conversation_id=new.conversation_id and user_id=new.sender_id; end if;
  if v_rank < 4 then
    v_reply := 'Настраивать фильтры могут только владелец и администраторы группы.';
  else
    v_action := lower(split_part(v_rest, ' ', 1));
    if v_action = 'links' and lower(split_part(v_rest, ' ', 2)) in ('on','off') then
      insert into public.rim_zladen_filter_settings(conversation_id, links_enabled, updated_by, updated_at)
      values(new.conversation_id, lower(split_part(v_rest, ' ', 2))='on', new.sender_id, now())
      on conflict(conversation_id) do update set links_enabled=excluded.links_enabled, updated_by=excluded.updated_by, updated_at=now();
      v_reply := 'Фильтр ссылок ' || case when lower(split_part(v_rest, ' ', 2))='on' then 'включён.' else 'выключен.' end;
    elsif v_action = 'word' and lower(split_part(v_rest, ' ', 2)) in ('add','del','remove') then
      v_term := lower(btrim(substr(v_rest, length(split_part(v_rest, ' ', 1)) + length(split_part(v_rest, ' ', 2)) + 3)));
      if length(v_term) < 2 or length(v_term) > 64 or v_term ~ '[[:cntrl:]]' then
        v_reply := 'Фраза должна содержать 2–64 символа без управляющих знаков.';
      elsif lower(split_part(v_rest, ' ', 2)) = 'add' then
        select * into v_settings from public.rim_zladen_filter_settings where conversation_id=new.conversation_id;
        v_count := cardinality(coalesce(v_settings.blocked_terms, '{}'::text[]));
        if v_count >= 50 and not (v_term = any(coalesce(v_settings.blocked_terms,'{}'::text[]))) then
          v_reply := 'Достигнут лимит 50 фраз в фильтре.';
        else
          insert into public.rim_zladen_filter_settings(conversation_id, blocked_terms, updated_by, updated_at)
          values(new.conversation_id, array[v_term], new.sender_id, now())
          on conflict(conversation_id) do update set
            blocked_terms = case when v_term=any(public.rim_zladen_filter_settings.blocked_terms) then public.rim_zladen_filter_settings.blocked_terms else array_append(public.rim_zladen_filter_settings.blocked_terms, v_term) end,
            updated_by=excluded.updated_by, updated_at=now();
          v_reply := 'Фраза добавлена в фильтр.';
        end if;
      else
        update public.rim_zladen_filter_settings
           set blocked_terms=array_remove(blocked_terms, v_term), updated_by=new.sender_id, updated_at=now()
         where conversation_id=new.conversation_id;
        v_reply := 'Фраза удалена из фильтра, если она была добавлена.';
      end if;
    elsif v_action = 'words' then
      select string_agg(term, ', ' order by term) into v_reply
        from public.rim_zladen_filter_settings s, unnest(s.blocked_terms) as term
       where s.conversation_id=new.conversation_id;
      v_reply := 'Фразы в фильтре: ' || coalesce(v_reply, 'нет');
    elsif v_action = 'status' then
      select * into v_settings from public.rim_zladen_filter_settings where conversation_id=new.conversation_id;
      v_reply := 'Фильтр ссылок: ' || case when coalesce(v_settings.links_enabled,false) then 'включён' else 'выключен' end || E'\n' ||
        'Фраз в фильтре: ' || cardinality(coalesce(v_settings.blocked_terms,'{}'::text[]))::text;
    else
      v_reply := 'Фильтры Злыди: фильтр ссылки вкл|выкл · фильтр слово добавить ФРАЗА · фильтр слово удалить ФРАЗА · фильтр слова · фильтр статус';
    end if;
    insert into public.rim_zladen_audit(conversation_id, actor_id, action, details)
    values(new.conversation_id, new.sender_id, 'content_filter_config', jsonb_build_object('command', v_action));
  end if;
  if v_reply is not null then
    insert into public.chat_messages(conversation_id, sender_id, body, client_message_id)
    values(new.conversation_id, v_bot.bot_user_id, left(v_reply, 3000), 'zladen-filter:' || new.id::text)
    on conflict(sender_id, client_message_id) do nothing;
  end if;
  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION private.rim_zladen_filter_content()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'private'
AS $function$
declare
  v_group public.conversations%rowtype;
  v_settings public.rim_zladen_filter_settings%rowtype;
  v_bot_id uuid;
  v_term text;
  v_reason text;
begin
  if new.sender_id is null or coalesce(new.body, '') = '' then return new; end if;
  select * into v_group from public.conversations where id = new.conversation_id;
  if not found or v_group.type <> 'group' or private.rim_zladen_scope_is_excluded(v_group.e2e_mode, v_group.is_secret) then return new; end if;
  select bot_user_id into v_bot_id from public.rim_system_bot_registry where bot_key = 'zladen' and is_active = true;
  if new.sender_id = v_bot_id then return new; end if;
  if v_group.created_by = new.sender_id or exists (
    select 1 from public.conversation_members
     where conversation_id = new.conversation_id and user_id = new.sender_id and role in ('owner','admin')
  ) then return new; end if;
  select * into v_settings from public.rim_zladen_filter_settings where conversation_id = new.conversation_id;
  if not found then return new; end if;
  if v_settings.links_enabled and new.body ~* '(https?://|www[.]|t[.]me/)' then
    v_reason := 'link';
  else
    select term into v_term
      from unnest(coalesce(v_settings.blocked_terms, '{}'::text[])) as term
     where length(term) between 2 and 64
       and position(lower(term) in lower(new.body)) > 0
     order by length(term) desc
     limit 1;
    if v_term is not null then v_reason := 'blocked_word'; end if;
  end if;
  if v_reason is not null then
    insert into public.rim_zladen_audit(conversation_id, actor_id, action, details)
    values (new.conversation_id, new.sender_id, 'content_filter_block', jsonb_build_object('reason', v_reason));
    return null;
  end if;
  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION private.rim_zladen_group_bot_arrival()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'private'
AS $function$
declare v_bot public.rim_system_bot_registry%rowtype; v_group public.conversations%rowtype; v_count bigint; v_message text;
begin
 select * into v_bot from public.rim_system_bot_registry where bot_key='zladen' and is_active=true;
 if v_bot.bot_user_id is null or new.user_id<>v_bot.bot_user_id then return new; end if;
 select * into v_group from public.conversations where id=new.conversation_id and type='group';
 if not found or private.rim_zladen_scope_is_excluded(v_group.e2e_mode, v_group.is_secret) then return new; end if;
 insert into public.rim_zladen_group_settings(conversation_id) values(new.conversation_id) on conflict do nothing;
 select count(*) into v_count from public.conversation_members where conversation_id=new.conversation_id;
 v_message:='Привет! Я Злыдя — системный помощник этой группы.'||E'\n\n'||'Я уже подключён и готов помогать с порядком, участниками и жизнью сообщества.'||E'\n\n'||'Для начала напиши «меню» — покажу доступные команды.'||E'\n'||'Правила: «правила»  •  Администрация: «админы»  •  Информация: «инфо»'||E'\n\n'||'Администраторы могут настроить приветствие командой «приветствие» и правила командой «установитьправила».'||E'\n'||'Участников в группе сейчас: '||v_count::text||'.';
 insert into public.chat_messages(conversation_id,sender_id,body,client_message_id)
 values(new.conversation_id,v_bot.bot_user_id,v_message,'zladen-group-arrival:'||new.conversation_id::text)
 on conflict(sender_id,client_message_id) do nothing;
 insert into public.rim_zladen_audit(conversation_id,actor_id,action,details)
 values(new.conversation_id,new.user_id,'zladen_added_to_group',jsonb_build_object('member_count',v_count));
 return new;
end; $function$;

CREATE OR REPLACE FUNCTION private.rim_zladen_group_welcome()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'private'
AS $function$
declare v_bot public.rim_system_bot_registry%rowtype; v_group public.conversations%rowtype; v_text text; v_name text; v_count bigint;
begin
 select * into v_group from public.conversations where id=new.conversation_id and type='group';
 if not found or private.rim_zladen_scope_is_excluded(v_group.e2e_mode, v_group.is_secret) then return new; end if;
 select * into v_bot from public.rim_system_bot_registry where bot_key='zladen' and is_active=true;
 if v_bot.bot_user_id is null or new.user_id=v_bot.bot_user_id then return new; end if;
 if not exists(select 1 from public.conversation_members where conversation_id=new.conversation_id and user_id=v_bot.bot_user_id) then return new; end if;
 insert into public.rim_zladen_group_settings(conversation_id) values(new.conversation_id) on conflict do nothing;
 select welcome_text into v_text from public.rim_zladen_group_settings where conversation_id=new.conversation_id and welcome_enabled;
 if v_text is null then return new; end if;
 select coalesce(nullif(p.display_name,''),nullif(p.username,''),'новый участник') into v_name from public.profiles p where p.id=new.user_id;
 v_name:=coalesce(v_name,'новый участник');
 select count(*) into v_count from public.conversation_members where conversation_id=new.conversation_id;
 v_text:=replace(replace(replace(v_text,'{user}',v_name),'{user_id}',new.user_id::text),'{count}',v_count::text);
 insert into public.chat_messages(conversation_id,sender_id,body,client_message_id)
 values(new.conversation_id,v_bot.bot_user_id,left(v_text,4000),'zladen-welcome-group:'||new.conversation_id::text||':'||new.user_id::text)
 on conflict(sender_id,client_message_id) do nothing;
 return new;
end; $function$;

CREATE OR REPLACE FUNCTION private.rim_zladen_handle_clan_commands()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'private', 'extensions'
AS $function$
declare
  v_bot public.rim_system_bot_registry%rowtype;
  v_conversation public.conversations%rowtype;
  v_token text;
  v_rest text;
  v_action text;
  v_args text[];
  v_reply text;
  v_slug text;
  v_name text;
  v_description text;
  v_code text;
  v_hash text;
  v_target uuid;
  v_clan public.rim_zladen_clans%rowtype;
  v_invite public.rim_zladen_clan_invites%rowtype;
  v_role text;
  v_members integer;
  v_lines text;
  v_id uuid;
begin
  if not private.rim_zladen_is_command(new.body) then return new; end if;
  if new.sender_id is null or coalesce(new.body, '') = '' then return new; end if;
  select * into v_bot from public.rim_system_bot_registry where bot_key = 'zladen' and is_active is true;
  if not found or v_bot.bot_user_id is null or new.sender_id = v_bot.bot_user_id then return new; end if;
  select * into v_conversation from public.conversations where id = new.conversation_id;
  if not found or private.rim_zladen_scope_is_excluded(v_conversation.e2e_mode, v_conversation.is_secret) then return new; end if;
  if not exists (select 1 from public.conversation_members where conversation_id = new.conversation_id and user_id = v_bot.bot_user_id) then return new; end if;
  if exists (select 1 from public.rim_system_bot_installs where user_id = new.sender_id and bot_key = 'zladen' and state in ('blocked', 'unsubscribed')) then return new; end if;

  v_token := private.rim_zladen_command_token(new.body);
  if v_token !~ '^[/!.]' then return new; end if;
  v_token := regexp_replace(v_token, '^[/!.]', '');
  v_token := regexp_replace(v_token, '@' || coalesce(v_bot.username, 'zladen_bot') || '$', '');
  if v_token <> 'clan' then return new; end if;
  v_rest := private.rim_zladen_command_rest(new.body);
  v_action := lower(split_part(v_rest, ' ', 1));

  if v_action in ('', 'help', 'menu') then
    v_reply := 'Кланы Злыди:' || E'\n' ||
      '/clan create slug | название | описание — создать клан' || E'\n' ||
      '/clan join slug — вступить в публичный клан' || E'\n' ||
      '/clan invite — создать код-приглашение' || E'\n' ||
      '/clan join CODE — вступить по приглашению' || E'\n' ||
      '/clan leave — покинуть клан' || E'\n' ||
      '/clan info [slug] — информация о клане' || E'\n' ||
      '/clan top — рейтинг публичных кланов' || E'\n' ||
      '/clan visibility public|private — доступ клану' || E'\n' ||
      '/clan kick UUID — исключить участника' || E'\n' ||
      '/clan promote UUID — назначить заместителя' || E'\n' ||
      '/clan delete — удалить клан';
  elsif v_action = 'create' then
    v_args := string_to_array(btrim(substr(v_rest, 7)), '|');
    if coalesce(array_length(v_args, 1), 0) <> 3 then
      v_reply := 'Формат: клан создать slug | название | описание.';
    else
      v_slug := lower(btrim(v_args[1])); v_name := left(btrim(v_args[2]), 80); v_description := left(btrim(v_args[3]), 500);
      if v_slug !~ '^[a-z0-9_-]{3,32}$' or v_name = '' then
        v_reply := 'Slug: 3–32 символа a-z, 0-9, _ или -; название обязательно.';
      elsif exists (select 1 from public.rim_zladen_clans where slug = v_slug) then
        v_reply := 'Такой клан уже существует.';
      else
        insert into public.rim_zladen_clans(owner_id, slug, name, description, is_public)
        values(new.sender_id, v_slug, v_name, v_description, true) returning * into v_clan;
        insert into public.rim_zladen_clan_members(clan_id, user_id, clan_role) values(v_clan.id, new.sender_id, 'leader');
        v_reply := 'Клан «' || v_name || '» создан. Slug: ' || v_slug || '.';
      end if;
    end if;
  elsif v_action = 'join' then
    v_code := btrim(split_part(v_rest, ' ', 2));
    if v_code = '' then v_reply := 'Формат: клан вступить slug или клан вступить CODE.';
    else
      v_hash := encode(digest(v_code, 'sha256'), 'hex');
      select * into v_invite from public.rim_zladen_clan_invites where code_hash = v_hash and expires_at > now() and uses < max_uses for update;
      if found then
        insert into public.rim_zladen_clan_members(clan_id, user_id, clan_role) values(v_invite.clan_id, new.sender_id, 'member') on conflict do nothing;
        update public.rim_zladen_clan_invites set uses = uses + 1 where id = v_invite.id;
        v_reply := 'Вступление по приглашению обработано.';
      else
        select * into v_clan from public.rim_zladen_clans where slug = lower(v_code) and is_public = true;
        if found then
          insert into public.rim_zladen_clan_members(clan_id, user_id, clan_role) values(v_clan.id, new.sender_id, 'member') on conflict do nothing;
          v_reply := 'Ты вступил в клан «' || v_clan.name || '».';
        else v_reply := 'Публичный клан или действующее приглашение не найдено.'; end if;
      end if;
    end if;
  elsif v_action = 'invite' then
    select c.* into v_clan from public.rim_zladen_clans c join public.rim_zladen_clan_members m on m.clan_id=c.id where m.user_id=new.sender_id order by m.joined_at desc limit 1;
    if not found then v_reply := 'Сначала вступи в клан или создай свой.';
    else
      v_code := encode(gen_random_bytes(16), 'hex'); v_hash := encode(digest(v_code, 'sha256'), 'hex');
      insert into public.rim_zladen_clan_invites(clan_id, code_hash, created_by) values(v_clan.id, v_hash, new.sender_id);
      v_reply := 'Код приглашения (показывается один раз): ' || v_code;
    end if;
  elsif v_action = 'leave' then
    delete from public.rim_zladen_clan_members m using public.rim_zladen_clans c where m.clan_id=c.id and m.user_id=new.sender_id and m.clan_role<>'leader';
    if found then v_reply := 'Ты покинул клан.'; else v_reply := 'Нет клана для выхода либо ты лидер. Передай лидерство или удали клан.'; end if;
  elsif v_action = 'info' then
    v_slug := lower(nullif(split_part(v_rest, ' ', 2), ''));
    select c.* into v_clan from public.rim_zladen_clans c where (v_slug is not null and c.slug=v_slug and (c.is_public or c.owner_id=new.sender_id or exists(select 1 from public.rim_zladen_clan_members m where m.clan_id=c.id and m.user_id=new.sender_id))) or (v_slug is null and exists(select 1 from public.rim_zladen_clan_members m where m.clan_id=c.id and m.user_id=new.sender_id)) limit 1;
    if found then select count(*) into v_members from public.rim_zladen_clan_members where clan_id=v_clan.id; v_reply := 'Клан: '||v_clan.name||E'\nSlug: '||v_clan.slug||E'\nУчастников: '||v_members::text||E'\nОписание: '||coalesce(v_clan.description,'—');
    else v_reply := 'Клан не найден или закрыт.'; end if;
  elsif v_action = 'top' then
    select string_agg('• '||c.name||' — '||coalesce(m.cnt,0)::text, E'\n' order by coalesce(m.cnt,0) desc) into v_lines from public.rim_zladen_clans c left join (select clan_id,count(*) cnt from public.rim_zladen_clan_members group by clan_id) m on m.clan_id=c.id where c.is_public limit 10;
    v_reply := 'Публичные кланы:'||E'\n'||coalesce(v_lines,'Пока нет кланов.');
  elsif v_action = 'visibility' then
    v_role := lower(split_part(v_rest, ' ', 2));
    update public.rim_zladen_clans c set is_public=(v_role='public'), updated_at=now() where c.owner_id=new.sender_id and exists(select 1 from public.rim_zladen_clan_members m where m.clan_id=c.id and m.user_id=new.sender_id and m.clan_role='leader') and v_role in ('public','private') returning * into v_clan;
    v_reply := case when found then 'Доступ клану «'||v_clan.name||'» изменён.' else 'Формат: клан доступ публичный|закрытый. Команда доступна владельцу.' end;
  elsif v_action = 'kick' then
    begin v_target := split_part(v_rest, ' ', 2)::uuid; exception when others then v_target := null; end;
    select c.* into v_clan from public.rim_zladen_clans c join public.rim_zladen_clan_members m on m.clan_id=c.id where m.user_id=new.sender_id and m.clan_role in ('leader','deputy') order by m.joined_at desc limit 1;
    if not found or v_target is null or v_target=v_clan.owner_id then v_reply := 'Формат: клан кик UUID. Нельзя исключить владельца.';
    else delete from public.rim_zladen_clan_members where clan_id=v_clan.id and user_id=v_target; v_reply := case when found then 'Участник исключён.' else 'Участник не найден.' end; end if;
  elsif v_action = 'promote' then
    begin v_target := split_part(v_rest, ' ', 2)::uuid; exception when others then v_target := null; end;
    select * into v_clan from public.rim_zladen_clans where owner_id=new.sender_id;
    if not found or v_target is null then v_reply := 'Назначать заместителей может только лидер.';
    else update public.rim_zladen_clan_members set clan_role='deputy' where clan_id=v_clan.id and user_id=v_target and clan_role='member'; v_reply := case when found then 'Участник назначен заместителем.' else 'Участник не найден или уже имеет роль.' end; end if;
  elsif v_action = 'delete' then
    select * into v_clan from public.rim_zladen_clans where owner_id=new.sender_id;
    if not found then v_reply := 'Удалить клан может только владелец.';
    else select count(*) into v_members from public.rim_zladen_clan_members where clan_id=v_clan.id; if v_members>1 then v_reply := 'Перед удалением исключи остальных участников.'; else delete from public.rim_zladen_clans where id=v_clan.id; v_reply := 'Клан удалён.'; end if; end if;
  else v_reply := 'Неизвестная команда. Напиши «меню» для списка команд.'; end if;

  if coalesce(v_reply,'')<>'' then
    insert into public.chat_messages(conversation_id,sender_id,body,client_message_id)
    values(new.conversation_id,v_bot.bot_user_id,left(v_reply,4000),'zladen-clan:'||new.id::text)
    on conflict(sender_id,client_message_id) do nothing;
    update public.conversations set last_message_at=now() where id=new.conversation_id;
  end if;
  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION private.rim_zladen_handle_command_controls()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'private'
AS $function$
declare
 v_bot public.rim_system_bot_registry%rowtype; v_group public.conversations%rowtype;
 v_token text; v_command text; v_rest text; v_args text[]; v_reply text;
 v_alias text; v_target text; v_rank integer:=0; v_level integer; v_enabled boolean;
begin
  if not private.rim_zladen_is_command(new.body) then return new; end if;
 if new.sender_id is null or coalesce(new.body,'')='' then return new; end if;
 select * into v_bot from public.rim_system_bot_registry where bot_key='zladen' and is_active=true;
 if not found or v_bot.bot_user_id is null or new.sender_id=v_bot.bot_user_id then return new; end if;
 select * into v_group from public.conversations where id=new.conversation_id and type='group';
 if not found or private.rim_zladen_scope_is_excluded(v_group.e2e_mode, v_group.is_secret) then return new; end if;
 if not exists(select 1 from public.conversation_members where conversation_id=new.conversation_id and user_id=v_bot.bot_user_id) then return new; end if;
 v_token:=private.rim_zladen_command_token(new.body);
 if v_token !~ '^[/!.]' then return new; end if;
 v_command:=regexp_replace(regexp_replace(v_token,'^[/!.]',''),'@'||coalesce(v_bot.username,'zladen_bot')||'$','');
 v_rest:=private.rim_zladen_command_rest(new.body);
 if v_group.created_by=new.sender_id then v_rank:=5;
 elsif exists(select 1 from public.conversation_members where conversation_id=new.conversation_id and user_id=new.sender_id and role in ('owner','admin')) then v_rank:=4;
 else select coalesce(max(rank),0) into v_rank from public.rim_zladen_chat_roles where conversation_id=new.conversation_id and user_id=new.sender_id; end if;

 if v_command='alias' then
  if v_rank<4 then v_reply:='Управлять псевдонимами команд могут только администраторы.';
  else
   v_args:=regexp_split_to_array(v_rest,'\s+');
   if lower(coalesce(v_args[1],''))='add' and coalesce(v_args[2],'') ~ '^[a-zа-яё0-9_]{2,32}$' and coalesce(v_args[3],'') ~ '^[a-z0-9_]{2,32}$' then
    insert into public.rim_zladen_command_aliases(conversation_id,alias,command,created_by)
    values(new.conversation_id,lower(v_args[2]),lower(v_args[3]),new.sender_id)
    on conflict(conversation_id,alias) do update set command=excluded.command,created_by=excluded.created_by;
    v_reply:='Псевдоним «'||lower(v_args[2])||'» теперь вызывает «'||lower(v_args[3])||'».';
   elsif lower(coalesce(v_args[1],''))='del' and coalesce(v_args[2],'')<>'' then
    delete from public.rim_zladen_command_aliases where conversation_id=new.conversation_id and alias=lower(v_args[2]);
    v_reply:='Псевдоним удалён (если существовал).';
   else v_reply:='Формат: псевдоним добавить имя команда или псевдоним удалить имя.'; end if;
  end if;
 elsif v_command='cmdperm' then
  if v_rank<4 then v_reply:='Настраивать права команд могут только администраторы.';
  else
   v_args:=regexp_split_to_array(v_rest,'\s+');
   if lower(coalesce(v_args[1],''))='list' then
    select string_agg(command||' — '||case when enabled then 'вкл.' else 'выкл.' end||', уровень '||min_rank::text,E'\n' order by command)
      into v_reply from public.rim_zladen_command_permissions where conversation_id=new.conversation_id;
    v_reply:='Права команд:'||E'\n'||coalesce(v_reply,'Пока используются стандартные права.');
   elsif lower(coalesce(v_args[1],'')) in ('set','off','on') and coalesce(v_args[2],'') ~ '^[a-z0-9_]{2,32}$' then
    v_target:=lower(v_args[2]);
    if lower(v_args[1])='set' then
     begin v_level:=coalesce(nullif(v_args[3],''),'0')::integer; exception when others then v_level:=-1; end;
     if v_level<0 or v_level>5 then v_reply:='Уровень должен быть от 0 до 5.';
     else
      insert into public.rim_zladen_command_permissions(conversation_id,command,enabled,min_rank,updated_by)
      values(new.conversation_id,v_target,true,v_level,new.sender_id)
      on conflict(conversation_id,command) do update set enabled=true,min_rank=excluded.min_rank,updated_by=excluded.updated_by,updated_at=now();
      v_reply:='Для выбранной команды установлен минимальный уровень '||v_level::text||'.';
     end if;
    else
     v_enabled:=lower(v_args[1])='on';
     insert into public.rim_zladen_command_permissions(conversation_id,command,enabled,min_rank,updated_by)
     values(new.conversation_id,v_target,v_enabled,0,new.sender_id)
     on conflict(conversation_id,command) do update set enabled=excluded.enabled,updated_by=excluded.updated_by,updated_at=now();
     v_reply:='Команда «'||v_target||'» теперь '||case when v_enabled then 'включена.' else 'отключена.' end;
    end if;
   else v_reply:='Формат: правакоманд список; правакоманд установить команда уровень; правакоманд выключить команда; правакоманд включить команда.'; end if;
  end if;
 end if;
 if v_reply is not null then
  insert into public.chat_messages(conversation_id,sender_id,body,client_message_id)
  values(new.conversation_id,v_bot.bot_user_id,left(v_reply,3000),'zladen-command-controls:'||new.id::text)
  on conflict(sender_id,client_message_id) do nothing;
 end if;
 return new;
end; $function$;

CREATE OR REPLACE FUNCTION private.rim_zladen_handle_extended_message()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'private'
AS $function$
declare
  v_bot public.rim_system_bot_registry%rowtype;
  v_group public.conversations%rowtype;
  v_token text;
  v_command text;
  v_rest text;
  v_reply text;
  v_rank integer:=0;
  v_target uuid;
  v_amount bigint;
  v_balance bigint;
  v_target_balance bigint;
  v_profile_visibility text;
  v_lookup text;
  v_target_rank integer:=0;
  v_title text;
  v_content text;
  v_parts text[];
  v_reason text;
  v_award text;
  v_award_title text;
  v_poll_id uuid;
  v_poll public.rim_zladen_polls%rowtype;
  v_option integer;
  v_message_id uuid;
  v_rows integer;
  v_duration text;
  v_duration_value integer;
  v_duration_unit text;
  v_reminder_text text;
  v_recurrence text := 'none';
  v_due_at timestamptz;
  v_reminder_id uuid;
  v_reminder_lines text;
begin
  if not private.rim_zladen_is_command(new.body) then return new; end if;
  if new.sender_id is null or coalesce(new.body,'')='' then return new; end if;
  select * into v_bot from public.rim_system_bot_registry where bot_key='zladen' and is_active=true;
  if not found or v_bot.bot_user_id is null or new.sender_id=v_bot.bot_user_id then return new; end if;
  if not exists(select 1 from public.conversation_members where conversation_id=new.conversation_id and user_id=v_bot.bot_user_id) then return new; end if;
  select * into v_group from public.conversations where id=new.conversation_id;
  if not found or private.rim_zladen_scope_is_excluded(v_group.e2e_mode, v_group.is_secret) then return new; end if;
  if exists(select 1 from public.rim_system_bot_installs where user_id=new.sender_id and bot_key='zladen' and state in ('blocked','unsubscribed')) then return new; end if;

  v_token:=private.rim_zladen_command_token(new.body);
  if v_token ~ '^[/!.]' then v_command:=regexp_replace(v_token,'^[/!.]',''); else v_command:=v_token; end if;
  v_command:=regexp_replace(v_command,'@'||coalesce(v_bot.username,'zladen_bot')||'$','');
  v_rest:=private.rim_zladen_command_rest(new.body);
  if lower(btrim(new.body))='кто я' then v_command:='me'; v_rest:=''; end if;
  if lower(btrim(new.body)) like 'кто ты %' then v_command:='who'; v_rest:=btrim(substr(btrim(new.body),length('кто ты ')+1)); end if;
  if lower(btrim(new.body))='мой баланс' then v_command:='balance'; v_rest:=''; end if;
  if lower(btrim(new.body))='моя репутация' then v_command:='rep'; v_rest:=''; end if; if lower(btrim(new.body))='мой профиль' then v_command:='profile'; v_rest:=''; end if;

  if v_group.type='group' then
    if v_group.created_by=new.sender_id then v_rank:=5;
    elsif exists(select 1 from public.conversation_members where conversation_id=new.conversation_id and user_id=new.sender_id and role in ('owner','admin')) then v_rank:=4;
    else select coalesce(max(rank),0) into v_rank from public.rim_zladen_chat_roles where conversation_id=new.conversation_id and user_id=new.sender_id; end if;
  else v_rank:=0; end if;

  -- Permission override is evaluated centrally before every supported command.
  if v_group.type='group' and exists(select 1 from public.rim_zladen_command_permissions where conversation_id=new.conversation_id and command=v_command and (not enabled or v_rank<min_rank)) then
    v_reply:='У тебя нет доступа к этой команде.';
  elsif v_command in ('me','анкета') or (v_command='profile' and v_rest='') then
    insert into public.rim_zladen_user_profiles(user_id) values(new.sender_id) on conflict do nothing;
    select bio,public_tag into v_content,v_title from public.rim_zladen_user_profiles where user_id=new.sender_id;
    select balance into v_balance from public.rim_zladen_wallets where user_id=new.sender_id;
    v_reply:='Твой профиль РИМ / Злыдя'||E'\nID: '||new.sender_id::text||E'\nОписание: '||coalesce(nullif(v_content,''),'не заполнено')||E'\nТег: '||coalesce(nullif(v_title,''),'нет')||E'\nБаланс: '||coalesce(v_balance,0)::text||' жетонов';
  elsif v_command='who' or (v_command='profile' and v_rest<>'') then
    v_lookup:=regexp_replace(split_part(v_rest,' ',1),'^@','');
    begin v_target:=v_lookup::uuid; exception when others then
      select id into v_target from public.profiles where lower(username)=lower(v_lookup) limit 1;
    end;
    if v_target is null then v_reply:='Пользователь не найден. Формат: кто UUID или @username';
    else
      select profile_visibility,bio,public_tag,reputation into v_profile_visibility,v_content,v_title,v_balance
        from public.rim_zladen_user_profiles where user_id=v_target;
      if not found or (v_profile_visibility='private' and v_target<>new.sender_id) or (v_profile_visibility='members' and v_target<>new.sender_id and (v_group.type<>'group' or not exists(select 1 from public.conversation_members where conversation_id=new.conversation_id and user_id=new.sender_id) or not exists(select 1 from public.conversation_members where conversation_id=new.conversation_id and user_id=v_target))) then v_reply:='Профиль не найден или скрыт настройками приватности.';
      else
        v_reply:='Профиль участника'||E'\nID: '||v_target::text||E'\nОписание: '||coalesce(nullif(v_content,''),'не заполнено')||E'\nТег: '||coalesce(nullif(v_title,''),'нет')||E'\nРепутация: '||coalesce(v_balance,0)::text;
      end if;
    end if;
  elsif v_command='privacy' then
    if lower(v_rest) not in ('public','members','private') then v_reply:='Формат: приватность публичный|участники|приватный';
    else
      insert into public.rim_zladen_user_profiles(user_id,profile_visibility) values(new.sender_id,lower(v_rest))
      on conflict(user_id) do update set profile_visibility=excluded.profile_visibility,updated_at=now();
      v_reply:='Настройка приватности профиля обновлена.';
    end if;
  elsif v_command='bio' then
    if length(v_rest)>1000 then v_reply:='Описание не должно превышать 1000 символов.';
    else
      insert into public.rim_zladen_user_profiles(user_id,bio) values(new.sender_id,v_rest)
      on conflict(user_id) do update set bio=excluded.bio,updated_at=now();
      v_reply:='Описание профиля обновлено.';
    end if;
  elsif v_command='tag' then
    if length(v_rest)>32 then v_reply:='Тег не должен превышать 32 символа.';
    else
      insert into public.rim_zladen_user_profiles(user_id,public_tag) values(new.sender_id,v_rest)
      on conflict(user_id) do update set public_tag=excluded.public_tag,updated_at=now();
      v_reply:='Тег профиля обновлён.';
    end if;
  elsif v_command='balance' then
    select balance into v_balance from public.rim_zladen_wallets where user_id=new.sender_id;
    v_reply:='Твой баланс: '||coalesce(v_balance,0)::text||' жетонов. Жетоны — внутренняя игровая единица РИМа без денежной стоимости.';
  elsif v_command='grant' and v_group.type='group' then
    begin v_target:=split_part(v_rest,' ',1)::uuid; exception when others then v_target:=null; end;
    begin v_amount:=split_part(v_rest,' ',2)::bigint; exception when others then v_amount:=null; end;
    v_reason:=btrim(substr(v_rest,length(split_part(v_rest,' ',1))+length(split_part(v_rest,' ',2))+3));
    if v_rank<4 then v_reply:='Начислять жетоны могут только администраторы.';
    elsif v_target is null or v_amount is null or v_amount<1 or v_amount>100000 then v_reply:='Формат: начислить @username количество причина (1–100000).';
    elsif not exists(select 1 from public.conversation_members where conversation_id=new.conversation_id and user_id=v_target) then v_reply:='Получатель должен состоять в этой беседе.';
    else
      insert into public.rim_zladen_wallets(user_id) values(v_target) on conflict do nothing;
      update public.rim_zladen_wallets set balance=balance+v_amount,updated_at=now() where user_id=v_target returning balance into v_target_balance;
      insert into public.rim_zladen_ledger(user_id,delta,balance_after,operation,operation_key,actor_id,reason,conversation_id)
      values(v_target,v_amount,v_target_balance,'grant','zladen-grant:'||new.id::text,new.sender_id,left(coalesce(nullif(v_reason,''),'Начисление администрацией'),500),new.conversation_id);
      v_reply:='Начислено '||v_amount::text||' жетонов.';
    end if;
  elsif v_command='pay' and v_group.type='group' then
    begin v_target:=split_part(v_rest,' ',1)::uuid; exception when others then v_target:=null; end;
    begin v_amount:=split_part(v_rest,' ',2)::bigint; exception when others then v_amount:=null; end;
    if v_target is null or v_amount is null or v_amount<1 or v_amount>100000 then v_reply:='Формат: перевод @username количество (1–100000).';
    elsif v_target=new.sender_id then v_reply:='Нельзя переводить жетоны самому себе.';
    elsif not exists(select 1 from public.conversation_members where conversation_id=new.conversation_id and user_id=v_target) then v_reply:='Получатель должен состоять в этой беседе.';
    else
      insert into public.rim_zladen_wallets(user_id) values(new.sender_id),(v_target) on conflict do nothing;
      update public.rim_zladen_wallets set balance=balance-v_amount,updated_at=now() where user_id=new.sender_id and balance>=v_amount returning balance into v_balance;
      if not found then v_reply:='Недостаточно жетонов для перевода.';
      else
        update public.rim_zladen_wallets set balance=balance+v_amount,updated_at=now() where user_id=v_target returning balance into v_target_balance;
        insert into public.rim_zladen_ledger(user_id,delta,balance_after,operation,operation_key,counterparty_id,actor_id,reason,conversation_id)
        values(new.sender_id,-v_amount,v_balance,'transfer_out','zladen-pay:'||new.id::text||':out',v_target,new.sender_id,'Перевод участнику',new.conversation_id),
              (v_target,v_amount,v_target_balance,'transfer_in','zladen-pay:'||new.id::text||':in',new.sender_id,new.sender_id,'Перевод от участника',new.conversation_id);
        v_reply:='Перевод выполнен: '||v_amount::text||' жетонов.';
      end if;
    end if;
  elsif v_command='rep' and v_group.type='group' then
    begin v_target:=nullif(split_part(v_rest,' ',1),'')::uuid; exception when others then v_target:=null; end;
    if v_target is null then
      select coalesce(reputation,0) into v_balance from public.rim_zladen_user_profiles where user_id=new.sender_id;
      v_reply:='Твоя репутация: '||coalesce(v_balance,0)::text||'. Чтобы отметить участника: репутация @username';
    elsif v_target=new.sender_id then v_reply:='Нельзя повышать собственную репутацию.';
    elsif not exists(select 1 from public.conversation_members where conversation_id=new.conversation_id and user_id=v_target) then v_reply:='Участник не найден в этой беседе.';
    else
      insert into public.rim_zladen_reputation_events(conversation_id,from_user,to_user) values(new.conversation_id,new.sender_id,v_target) on conflict do nothing;
      get diagnostics v_rows=row_count;
      if v_rows=0 then v_reply:='Ты уже отмечал этого участника сегодня.';
      else
        insert into public.rim_zladen_user_profiles(user_id,reputation) values(v_target,1)
        on conflict(user_id) do update set reputation=public.rim_zladen_user_profiles.reputation+1,updated_at=now();
        v_reply:='Репутация участника повышена на 1.';
      end if;
    end if;
  elsif v_command='note' then
    v_parts:=string_to_array(v_rest,'|');
    if array_length(v_parts,1) is null or array_length(v_parts,1)<2 then v_reply:='Формат: заметка название | текст';
    else
      v_title:=left(btrim(v_parts[1]),100); v_content:=left(btrim(array_to_string(v_parts[2:array_length(v_parts,1)],'|')),10000);
      if v_title='' or v_content='' then v_reply:='Название и текст заметки не должны быть пустыми.';
      else
        insert into public.rim_zladen_notes(owner_id,conversation_id,title,content) values(new.sender_id,new.conversation_id,v_title,v_content);
        v_reply:='Заметка сохранена.';
      end if;
    end if;
  elsif v_command='notes' then
    select string_agg('• '||title,' '||E'\n' order by updated_at desc) into v_reply from (select title,updated_at from public.rim_zladen_notes where owner_id=new.sender_id order by updated_at desc limit 10) n;
    v_reply:='Твои заметки:'||E'\n'||coalesce(v_reply,'Пока нет заметок.');
  elsif v_command='report' and v_group.type='group' then
    begin v_target:=nullif(split_part(v_rest,' ',1),'')::uuid; exception when others then v_target:=null; end;
    v_reason:=btrim(substr(v_rest,length(split_part(v_rest,' ',1))+1));
    if v_target is null or length(v_reason)<2 then v_reply:='Формат: жалоба @username причина';
    elsif v_target=new.sender_id then v_reply:='Нельзя отправить жалобу на себя.';
    elsif not exists(select 1 from public.conversation_members where conversation_id=new.conversation_id and user_id=v_target) then v_reply:='Участник не найден в этой беседе.';
    else
      insert into public.rim_zladen_reports(conversation_id,reporter_id,target_user_id,reason) values(new.conversation_id,new.sender_id,v_target,left(v_reason,120));
      v_reply:='Жалоба зарегистрирована. Её рассмотрит администрация беседы.';
    end if;
  elsif v_command='antispam' and v_group.type='group' then
    if v_rank<4 then v_reply:='Настраивать антиспам могут администраторы беседы.';
    elsif lower(v_rest) not in ('on','off') then v_reply:='Формат: антиспам вкл или антиспам выкл';
    else
      insert into public.rim_zladen_antispam_settings(conversation_id,enabled,updated_by) values(new.conversation_id,lower(v_rest)='on',new.sender_id)
      on conflict(conversation_id) do update set enabled=excluded.enabled,updated_by=excluded.updated_by,updated_at=now();
      v_reply:='Антифлуд '||case when lower(v_rest)='on' then 'включён' else 'выключен' end||'. Порог: 8 сообщений за 10 секунд или более 3 повторов.';
    end if;
  elsif v_command='rank' and v_group.type='group' then
    begin v_target:=split_part(v_rest,' ',1)::uuid; exception when others then v_target:=null; end;
    begin v_option:=split_part(v_rest,' ',2)::integer; exception when others then v_option:=null; end;
    v_title:=btrim(substr(v_rest,length(split_part(v_rest,' ',1))+length(split_part(v_rest,' ',2))+3));
    if v_rank<4 then v_reply:='Назначать должности могут администраторы.';
    elsif v_target is null or v_option is null or v_option<1 or v_option>4 then v_reply:='Формат: должность @username уровень(1–4) название';
    elsif v_target=new.sender_id or v_target=v_group.created_by or not exists(select 1 from public.conversation_members where conversation_id=new.conversation_id and user_id=v_target) then v_reply:='Нельзя назначить должность себе, создателю или неучастнику.';
    elsif exists(select 1 from public.conversation_members where conversation_id=new.conversation_id and user_id=v_target and role in ('owner','admin')) then v_reply:='Нельзя изменить встроенную роль администратора.';
    else
      select coalesce(max(rank),0) into v_target_rank from public.rim_zladen_chat_roles where conversation_id=new.conversation_id and user_id=v_target;
      if v_target_rank>=v_rank or (v_rank=4 and v_option>=4) then
        v_reply:='Нельзя назначить равную или более высокую должность. Уровень 4 может назначать только создатель беседы.';
      else
      insert into public.rim_zladen_chat_roles(conversation_id,user_id,rank,title,appointed_by) values(new.conversation_id,v_target,v_option,left(coalesce(v_title,''),40),new.sender_id)
      on conflict(conversation_id,user_id) do update set rank=excluded.rank,title=excluded.title,appointed_by=excluded.appointed_by,updated_at=now();
      insert into public.rim_zladen_audit(conversation_id,actor_id,action,target_user_id,details) values(new.conversation_id,new.sender_id,'rank_set',v_target,jsonb_build_object('rank',v_option,'title',left(coalesce(v_title,''),40)));
      v_reply:='Должность участника обновлена.';
      end if;
    end if;
  elsif v_command='award' and v_group.type='group' then
    begin v_target:=split_part(v_rest,' ',1)::uuid; exception when others then v_target:=null; end;
    v_award:=lower(split_part(v_rest,' ',2));
    v_reason:=btrim(substr(v_rest,length(split_part(v_rest,' ',1))+length(split_part(v_rest,' ',2))+3));
    if v_rank<4 then v_reply:='Выдавать награды могут администраторы.';
    elsif v_target is null or v_award='' or not exists(select 1 from public.rim_zladen_award_catalog where award_key=v_award and is_active) then v_reply:='Формат: выдатьнаграду @username merit_1 причина. Доступны merit_1 … merit_8.';
    elsif not exists(select 1 from public.conversation_members where conversation_id=new.conversation_id and user_id=v_target) then v_reply:='Участник не найден в беседе.';
    else
      insert into public.rim_zladen_user_awards(user_id,conversation_id,award_key,granted_by,reason) values(v_target,new.conversation_id,v_award,new.sender_id,left(coalesce(v_reason,'Награда за вклад в сообщество'),500));
      select title into v_award_title from public.rim_zladen_award_catalog where award_key=v_award;
      v_reply:='Награда выдана: '||v_award_title||'.';
    end if;
  elsif v_command='awards' then
    begin v_target:=nullif(split_part(v_rest,' ',1),'')::uuid; exception when others then v_target:=null; end;
    v_target:=coalesce(v_target,new.sender_id);
    if v_target<>new.sender_id and v_rank<4 then v_reply:='Чужие награды могут просматривать только администраторы.';
    else
      select string_agg('• '||a.title,' '||E'\n' order by a.tier) into v_reply
      from public.rim_zladen_user_awards u join public.rim_zladen_award_catalog a on a.award_key=u.award_key
      where u.user_id=v_target and u.revoked_at is null and (u.expires_at is null or u.expires_at>now());
      v_reply:='Награды:'||E'\n'||coalesce(v_reply,'Наград пока нет.');
    end if;
  elsif v_command='top' and v_group.type='group' then
    select string_agg((rn::text||'. '||coalesce(display_name,username,'Участник')||' — '||message_count::text),' '||E'\n' order by message_count desc)
    into v_reply from (
      select row_number() over(order by s.message_count desc,s.last_message_at desc) as rn,s.message_count,p.display_name,p.username
      from public.rim_zladen_chat_member_stats s left join public.profiles p on p.id=s.user_id
      where s.conversation_id=new.conversation_id order by s.message_count desc,s.last_message_at desc limit 10
    ) ranked;
    v_reply:='Топ активности беседы:'||E'\n'||coalesce(v_reply,'Статистики пока нет.');
  elsif v_command='bookmark' then
    begin v_message_id:=split_part(v_rest,' ',1)::uuid; exception when others then v_message_id:=null; end;
    v_title:=btrim(substr(v_rest,length(split_part(v_rest,' ',1))+1));
    if v_message_id is null or not exists(select 1 from public.chat_messages where id=v_message_id and conversation_id=new.conversation_id) then v_reply:='Формат: закладка UUID_сообщения [подпись]. Сообщение должно быть в этой беседе.';
    else
      insert into public.rim_zladen_bookmarks(owner_id,conversation_id,message_id,label) values(new.sender_id,new.conversation_id,v_message_id,left(v_title,120)) on conflict(owner_id,message_id) do update set label=excluded.label;
      v_reply:='Сообщение добавлено в закладки.';
    end if;
  elsif v_command='bookmarks' then
    select string_agg('• '||coalesce(nullif(label,''),'Сообщение')||' — '||message_id::text,' '||E'\n' order by created_at desc)
      into v_reply from (select label,message_id,created_at from public.rim_zladen_bookmarks where owner_id=new.sender_id and conversation_id=new.conversation_id order by created_at desc limit 10) b;
    v_reply:='Закладки этой беседы:'||E'\n'||coalesce(v_reply,'Закладок пока нет.');
  elsif v_command='unbookmark' then
    begin v_message_id:=split_part(v_rest,' ',1)::uuid; exception when others then v_message_id:=null; end;
    if v_message_id is null then v_reply:='Формат: убратьзакладку UUID_сообщения';
    else delete from public.rim_zladen_bookmarks where owner_id=new.sender_id and message_id=v_message_id; v_reply:='Закладка удалена (если существовала).'; end if;
  elsif v_command='poll' and v_group.type='group' then
    v_parts:=string_to_array(v_rest,'|');
    if array_length(v_parts,1) is null or array_length(v_parts,1)<3 or array_length(v_parts,1)>11 then v_reply:='Формат: опрос вопрос | вариант 1 | вариант 2 [| ещё варианты]. Нужно 2–10 вариантов.';
    else
      v_title:=left(btrim(v_parts[1]),500);
      if v_title='' or exists(select 1 from unnest(v_parts[2:array_length(v_parts,1)]) x where btrim(x)='') then v_reply:='Вопрос и варианты не должны быть пустыми.';
      else
        insert into public.rim_zladen_polls(conversation_id,creator_id,question,options) values(new.conversation_id,new.sender_id,v_title,to_jsonb(v_parts[2:array_length(v_parts,1)])) returning id into v_poll_id;
        v_reply:='Голосование создано. ID: '||v_poll_id::text||E'\nГолосуй: голос '||v_poll_id::text||' номер_варианта';
      end if;
    end if;
  elsif v_command='vote' and v_group.type='group' then
    begin v_poll_id:=split_part(v_rest,' ',1)::uuid; exception when others then v_poll_id:=null; end;
    begin v_option:=split_part(v_rest,' ',2)::integer; exception when others then v_option:=null; end;
    select * into v_poll from public.rim_zladen_polls where id=v_poll_id and conversation_id=new.conversation_id;
    if not found or v_poll.is_closed or (v_poll.closes_at is not null and v_poll.closes_at<=now()) then v_reply:='Голосование не найдено или уже закрыто.';
    elsif v_option is null or v_option<1 or v_option>jsonb_array_length(v_poll.options) then v_reply:='Укажи номер существующего варианта.';
    else
      insert into public.rim_zladen_poll_votes(poll_id,user_id,option_index) values(v_poll_id,new.sender_id,v_option-1)
      on conflict(poll_id,user_id) do update set option_index=excluded.option_index,created_at=now();
      v_reply:='Твой голос учтён. Его можно изменить повторной командой «голос».';
    end if;
  elsif v_command='pollclose' and v_group.type='group' then
    begin v_poll_id:=split_part(v_rest,' ',1)::uuid; exception when others then v_poll_id:=null; end;
    update public.rim_zladen_polls set is_closed=true where id=v_poll_id and conversation_id=new.conversation_id and (creator_id=new.sender_id or v_rank>=4);
    get diagnostics v_rows=row_count;
    v_reply:=case when v_rows>0 then 'Голосование закрыто.' else 'Не удалось закрыть голосование: проверь ID и права.' end;
  elsif v_command='pollresults' and v_group.type='group' then
    begin v_poll_id:=split_part(v_rest,' ',1)::uuid; exception when others then v_poll_id:=null; end;
    select * into v_poll from public.rim_zladen_polls where id=v_poll_id and conversation_id=new.conversation_id;
    if not found then v_reply:='Голосование не найдено.';
    else
      select string_agg((o.ordinality::text||'. '||o.option_text||' — '||coalesce(v.cnt,0)::text),' '||E'\n' order by o.ordinality)
      into v_reply from jsonb_array_elements_text(v_poll.options) with ordinality as o(option_text,ordinality)
      left join (select option_index,count(*) cnt from public.rim_zladen_poll_votes where poll_id=v_poll_id group by option_index) v on v.option_index=o.ordinality-1;
      v_reply:='Результаты: '||v_poll.question||E'\n'||coalesce(v_reply,'Голосов пока нет.');
    end if;
  elsif v_command='remind' then
    v_duration:=lower(split_part(v_rest,' ',1));
    if v_duration='list' then
      select string_agg(left(id::text,8)||' · '||to_char(due_at at time zone 'UTC','DD.MM.YYYY HH24:MI')||' UTC · '||left(reminder_text,90),E'\n' order by due_at)
        into v_reminder_lines
      from (select id,due_at,reminder_text from public.rim_zladen_reminders
        where user_id=new.sender_id and conversation_id=new.conversation_id and status='pending'
        order by due_at limit 10) r;
      v_reply:='Твои ближайшие напоминания:'||E'\n'||coalesce(v_reminder_lines,'Активных напоминаний нет.')||E'\nОтмена: напоминание отменить ID.';
    elsif v_duration='cancel' then
      v_reminder_text:=lower(btrim(split_part(v_rest,' ',2)));
      if v_reminder_text !~ '^[0-9a-f]{8,36}$' then
        v_reply:='Укажи ID напоминания из команды «напоминание список». Нужны первые 8 символов UUID.';
      else
        with target as (
          select id from public.rim_zladen_reminders
          where user_id=new.sender_id and conversation_id=new.conversation_id and status='pending'
            and id::text like v_reminder_text||'%'
          order by due_at limit 1 for update
        )
        update public.rim_zladen_reminders r set status='cancelled' from target t where r.id=t.id;
        get diagnostics v_rows=row_count;
        v_reply:=case when v_rows>0 then 'Напоминание отменено.' else 'Активное напоминание не найдено.' end;
      end if;
    else
      if v_duration !~ '^[1-9][0-9]{0,3}(m|h|d|w)$' then
        v_reply:='Формат: напоминание 10м текст, напоминание 2ч текст, напоминание 1д ежедневно текст. Просмотр: напоминание список.';
      else
        v_duration_value:=substring(v_duration from '^[0-9]+')::integer;
        v_duration_unit:=right(v_duration,1);
        if v_duration_value>365 then
          v_reply:='Интервал слишком большой. Максимум — 365 единиц.';
        else
          v_recurrence:=lower(split_part(v_rest,' ',2));
          if v_recurrence not in ('daily','weekly','monthly') then v_recurrence:='none'; end if;
          if v_recurrence='none' then
            v_reminder_text:=btrim(substr(v_rest,length(v_duration)+2));
          else
            v_reminder_text:=btrim(substr(v_rest,length(v_duration)+length(v_recurrence)+3));
          end if;
          if char_length(v_reminder_text) not between 1 and 1000 then
            v_reply:='Текст напоминания должен содержать от 1 до 1000 символов.';
          else
            v_due_at:=now()+case v_duration_unit
              when 'm' then make_interval(mins=>v_duration_value)
              when 'h' then make_interval(hours=>v_duration_value)
              when 'd' then make_interval(days=>v_duration_value)
              when 'w' then make_interval(weeks=>v_duration_value)
            end;
            insert into public.rim_zladen_reminders(user_id,conversation_id,reminder_text,due_at,timezone,recurrence)
            values(new.sender_id,new.conversation_id,v_reminder_text,v_due_at,'UTC',v_recurrence)
            returning id into v_reminder_id;
            v_reply:='Напоминание создано: '||to_char(v_due_at at time zone 'UTC','DD.MM.YYYY HH24:MI')||' UTC.'||
              case when v_recurrence='none' then '' else ' Повтор: '||v_recurrence||'.' end||
              E'\n'||'ID: '||left(v_reminder_id::text,8)||'. Просмотр: /remind list.';
          end if;
        end if;
      end if;
    end if;
  end if;

  if v_reply is not null and length(v_reply)>0 then
    insert into public.chat_messages(conversation_id,sender_id,body,client_message_id)
    values(new.conversation_id,v_bot.bot_user_id,left(v_reply,4000),'zladen-ext:'||new.id::text)
    on conflict(sender_id,client_message_id) do nothing;
    update public.conversations set last_message_at=now() where id=new.conversation_id;
  end if;
  return new;
end; $function$;

CREATE OR REPLACE FUNCTION private.rim_zladen_handle_games_economy_triggers()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'private'
AS $function$
declare
 v_bot public.rim_system_bot_registry%rowtype; v_group public.conversations%rowtype;
 v_token text; v_command text; v_rest text; v_reply text; v_args text[];
 v_rank integer:=0; v_item text; v_qty integer; v_price bigint; v_amount bigint;
 v_balance bigint; v_target_balance bigint; v_listing uuid;
 v_listing_row public.rim_zladen_market_listings%rowtype;
 v_question public.rim_zladen_quiz_questions%rowtype;
 v_day date:=(now() at time zone 'utc')::date;
 v_choice integer; v_correct boolean; v_reward bigint; v_trigger record;
 v_match text; v_action_text text; v_action_points bigint; v_action_type text;
 v_action_config jsonb; v_reply_id uuid; v_rows integer;
begin
  if not private.rim_zladen_is_command(new.body) then return new; end if;
 if new.sender_id is null or coalesce(new.body,'')='' then return new; end if;
 select * into v_bot from public.rim_system_bot_registry where bot_key='zladen' and is_active=true;
 if not found or v_bot.bot_user_id is null or new.sender_id=v_bot.bot_user_id then return new; end if;
 select * into v_group from public.conversations where id=new.conversation_id;
 if not found or private.rim_zladen_scope_is_excluded(v_group.e2e_mode, v_group.is_secret) then return new; end if;
 if not exists(select 1 from public.conversation_members where conversation_id=new.conversation_id and user_id=v_bot.bot_user_id) then return new; end if;
 if exists(select 1 from public.rim_system_bot_installs where user_id=new.sender_id and bot_key='zladen' and state in ('blocked','unsubscribed')) then return new; end if;
 v_token:=private.rim_zladen_command_token(new.body);
 if v_token !~ '^[/!.]' then v_command:=''; else v_command:=regexp_replace(v_token,'^[/!.]',''); end if;
 v_command:=regexp_replace(v_command,'@'||coalesce(v_bot.username,'zladen_bot')||'$','');
 v_rest:=private.rim_zladen_command_rest(new.body);
 if v_group.created_by=new.sender_id then v_rank:=5;
 elsif exists(select 1 from public.conversation_members where conversation_id=new.conversation_id and user_id=new.sender_id and role in ('owner','admin')) then v_rank:=4;
 else select coalesce(max(rank),0) into v_rank from public.rim_zladen_chat_roles where conversation_id=new.conversation_id and user_id=new.sender_id; end if;
 insert into public.rim_zladen_wallets(user_id) values(new.sender_id) on conflict do nothing;

 if v_command='daily' then
  v_reward:=25;
  insert into public.rim_zladen_daily_claims(user_id,day_key,reward) values(new.sender_id,v_day,v_reward) on conflict do nothing;
  get diagnostics v_rows=row_count;
  if v_rows=0 then v_reply:='Ежедневная награда уже получена. Возвращайся после смены дня UTC.';
  else
   update public.rim_zladen_wallets set balance=balance+v_reward,updated_at=now() where user_id=new.sender_id returning balance into v_balance;
   insert into public.rim_zladen_ledger(user_id,delta,balance_after,operation,operation_key,reason,conversation_id)
   values(new.sender_id,v_reward,v_balance,'grant','zladen-daily:'||new.sender_id::text||':'||v_day::text,'Ежедневная награда',new.conversation_id);
   v_reply:='Ежедневная награда: +'||v_reward::text||' жетонов. Баланс: '||v_balance::text||'.';
  end if;
 elsif v_command='quiz' then
  select * into v_question from public.rim_zladen_quiz_questions where is_active order by md5(id::text||v_day::text||new.sender_id::text) limit 1;
  if not found then v_reply:='Вопросы викторины пока не добавлены.';
  else
   insert into public.rim_zladen_quiz_sessions(user_id,day_key,question_id) values(new.sender_id,v_day,v_question.id) on conflict(user_id,day_key) do nothing;
   select q.* into v_question from public.rim_zladen_quiz_sessions s join public.rim_zladen_quiz_questions q on q.id=s.question_id where s.user_id=new.sender_id and s.day_key=v_day;
   select string_agg((o.ordinality::text||'. '||o.option_text),E'\n' order by o.ordinality) into v_action_text
    from jsonb_array_elements_text(v_question.options) with ordinality as o(option_text,ordinality);
   v_reply:='Викторина дня:'||E'\n'||v_question.question||E'\n'||v_action_text||E'\nОтвет: ответ номер. За правильный ответ — 20 жетонов. Попытка одна в день.';
  end if;
 elsif v_command='answer' then
  begin v_choice:=split_part(v_rest,' ',1)::integer; exception when others then v_choice:=null; end;
  select q.* into v_question from public.rim_zladen_quiz_sessions s join public.rim_zladen_quiz_questions q on q.id=s.question_id where s.user_id=new.sender_id and s.day_key=v_day;
  if not found then v_reply:='Сначала получи вопрос командой «викторина».';
  else
   update public.rim_zladen_quiz_sessions set answered_at=now(),is_correct=(v_choice=q.correct_option)
   from public.rim_zladen_quiz_questions q
   where public.rim_zladen_quiz_sessions.question_id=q.id and user_id=new.sender_id and day_key=v_day and answered_at is null and v_choice between 1 and jsonb_array_length(q.options);
   get diagnostics v_rows=row_count;
   if v_rows=0 then
    if exists(select 1 from public.rim_zladen_quiz_sessions where user_id=new.sender_id and day_key=v_day and answered_at is not null) then v_reply:='Сегодняшняя попытка уже использована. Новая викторина будет доступна завтра.';
    else v_reply:='Укажи номер варианта из списка.'; end if;
   else
    select is_correct into v_correct from public.rim_zladen_quiz_sessions where user_id=new.sender_id and day_key=v_day;
    if v_correct then
     update public.rim_zladen_wallets set balance=balance+20,updated_at=now() where user_id=new.sender_id returning balance into v_balance;
     insert into public.rim_zladen_ledger(user_id,delta,balance_after,operation,operation_key,reason,conversation_id)
     values(new.sender_id,20,v_balance,'grant','zladen-quiz:'||new.sender_id::text||':'||v_day::text,'Награда за викторину',new.conversation_id);
     v_reply:='Верно! +20 жетонов. Баланс: '||v_balance::text||E'\n'||coalesce(v_question.explanation,'');
    else v_reply:='Неверно. Попытка на сегодня использована. '||coalesce(v_question.explanation,''); end if;
   end if;
  end if;
 elsif v_command='shop' then
  select string_agg(item_key||' — '||title||' ('||base_price::text||' жет.)'||case when description<>'' then ' · '||description else '' end,E'\n' order by base_price)
   into v_reply from public.rim_zladen_item_catalog where is_active;
  v_reply:='Магазин Злыди:'||E'\n'||coalesce(v_reply,'Каталог пуст.')||E'\nПокупка: купить ключ [количество].';
 elsif v_command='buy' then
  v_args:=regexp_split_to_array(v_rest,'\s+'); v_item:=lower(coalesce(v_args[1],''));
  begin v_qty:=coalesce(nullif(v_args[2],''),'1')::integer; exception when others then v_qty:=0; end;
  select base_price into v_price from public.rim_zladen_item_catalog where item_key=v_item and is_active;
  if not found or v_qty<1 or v_qty>100 then v_reply:='Формат: купить ключ [количество]. Список предметов: магазин.';
  elsif v_price>9000000000000000/v_qty then v_reply:='Слишком большая сумма.';
  else
   v_amount:=v_price*v_qty;
   update public.rim_zladen_wallets set balance=balance-v_amount,updated_at=now() where user_id=new.sender_id and balance>=v_amount returning balance into v_balance;
   if not found then v_reply:='Недостаточно жетонов. Посмотри баланс: баланс.';
   else
    insert into public.rim_zladen_inventory(user_id,item_key,quantity) values(new.sender_id,v_item,v_qty)
    on conflict(user_id,item_key) do update set quantity=public.rim_zladen_inventory.quantity+excluded.quantity,updated_at=now();
    insert into public.rim_zladen_ledger(user_id,delta,balance_after,operation,operation_key,reason,conversation_id)
    values(new.sender_id,-v_amount,v_balance,'purchase','zladen-shop:'||new.id::text,'Покупка: '||v_item||' × '||v_qty::text,new.conversation_id);
    v_reply:='Покупка завершена: '||v_item||' × '||v_qty::text||'. Потрачено: '||v_amount::text||' жетонов. Остаток: '||v_balance::text||'.';
   end if;
  end if;
 elsif v_command='inventory' or v_command='inv' then
  select string_agg(c.title||' × '||i.quantity::text,' · ' order by c.title) into v_reply
   from public.rim_zladen_inventory i join public.rim_zladen_item_catalog c using(item_key) where i.user_id=new.sender_id and i.quantity>0;
  v_reply:='Инвентарь:'||E'\n'||coalesce(v_reply,'Пока пуст. Загляни в «магазин».');
 elsif v_command='market' then
  select string_agg(id::text||' · '||c.title||' × '||quantity::text||' · '||unit_price::text||' жет./шт. · продавец '||left(seller_id::text,8),E'\n' order by created_at desc)
   into v_reply from (select * from public.rim_zladen_market_listings where status='active' order by created_at desc limit 12) m join public.rim_zladen_item_catalog c using(item_key);
  v_reply:='Рынок участников:'||E'\n'||coalesce(v_reply,'Активных объявлений нет.')||E'\nКупить: купилот ID_объявления количество.';
 elsif v_command='market_sell' then
  v_args:=regexp_split_to_array(v_rest,'\s+'); v_item:=lower(coalesce(v_args[1],''));
  begin v_qty:=coalesce(nullif(v_args[2],''),'0')::integer; v_price:=coalesce(nullif(v_args[3],''),'0')::bigint; exception when others then v_qty:=0; v_price:=0; end;
  if v_qty<1 or v_qty>100000 or v_price<1 or v_price>1000000000 or not exists(select 1 from public.rim_zladen_item_catalog where item_key=v_item and is_active) then v_reply:='Формат: продать ключ количество цена_за_штуку. Предмет должен быть в инвентаре.';
  else
   update public.rim_zladen_inventory set quantity=quantity-v_qty,updated_at=now() where user_id=new.sender_id and item_key=v_item and quantity>=v_qty;
   if not found then v_reply:='В инвентаре недостаточно предметов.';
   else
    insert into public.rim_zladen_market_listings(seller_id,item_key,quantity,unit_price) values(new.sender_id,v_item,v_qty,v_price) returning id into v_listing;
    v_reply:='Объявление создано. ID: '||v_listing::text||E'\nЦена за штуку: '||v_price::text||' жетонов. Просмотр: рынок.';
   end if;
  end if;
 elsif v_command='market_buy' then
  v_args:=regexp_split_to_array(v_rest,'\s+');
  begin v_listing:=v_args[1]::uuid; v_qty:=coalesce(nullif(v_args[2],''),'1')::integer; exception when others then v_listing:=null; v_qty:=0; end;
  if v_listing is null or v_qty<1 or v_qty>100000 then v_reply:='Формат: купилот UUID_объявления [количество].';
  else
   select * into v_listing_row from public.rim_zladen_market_listings where id=v_listing and status='active' for update;
   if not found or v_listing_row.quantity<v_qty or v_listing_row.seller_id=new.sender_id then v_reply:='Объявление недоступно, количества не хватает или нельзя купить собственный лот.';
   elsif v_listing_row.unit_price>9000000000000000/v_qty then v_reply:='Сумма слишком велика.';
   else
    v_amount:=v_listing_row.unit_price*v_qty;
    insert into public.rim_zladen_wallets(user_id) values(v_listing_row.seller_id) on conflict do nothing;
    update public.rim_zladen_wallets set balance=balance-v_amount,updated_at=now() where user_id=new.sender_id and balance>=v_amount returning balance into v_balance;
    if not found then v_reply:='Недостаточно жетонов.';
    else
     update public.rim_zladen_wallets set balance=balance+v_amount,updated_at=now() where user_id=v_listing_row.seller_id returning balance into v_target_balance;
     insert into public.rim_zladen_inventory(user_id,item_key,quantity) values(new.sender_id,v_listing_row.item_key,v_qty)
     on conflict(user_id,item_key) do update set quantity=public.rim_zladen_inventory.quantity+excluded.quantity,updated_at=now();
     update public.rim_zladen_market_listings set quantity=quantity-v_qty,status=case when quantity-v_qty=0 then 'sold' else 'active' end,updated_at=now() where id=v_listing;
     insert into public.rim_zladen_ledger(user_id,delta,balance_after,operation,operation_key,counterparty_id,reason,conversation_id)
     values(new.sender_id,-v_amount,v_balance,'purchase','zladen-market:'||new.id::text||':buyer',v_listing_row.seller_id,'Покупка на рынке',new.conversation_id),
       (v_listing_row.seller_id,v_amount,v_target_balance,'grant','zladen-market:'||new.id::text||':seller',new.sender_id,'Продажа на рынке',new.conversation_id);
     v_reply:='Покупка на рынке завершена. Получено: '||v_listing_row.item_key||' × '||v_qty::text||'. Списано: '||v_amount::text||' жетонов.';
    end if;
   end if;
  end if;
 elsif v_command='market_cancel' then
  begin v_listing:=split_part(v_rest,' ',1)::uuid; exception when others then v_listing:=null; end;
  select * into v_listing_row from public.rim_zladen_market_listings where id=v_listing and seller_id=new.sender_id and status='active' for update;
  if not found then v_reply:='Активное объявление не найдено.';
  else
   update public.rim_zladen_market_listings set status='cancelled',updated_at=now() where id=v_listing;
   insert into public.rim_zladen_inventory(user_id,item_key,quantity) values(new.sender_id,v_listing_row.item_key,v_listing_row.quantity)
   on conflict(user_id,item_key) do update set quantity=public.rim_zladen_inventory.quantity+excluded.quantity,updated_at=now();
   v_reply:='Объявление снято. Предметы возвращены в инвентарь.';
  end if;
 elsif v_command='economy_top' then
  select string_agg(rn::text||'. '||left(user_id::text,8)||' — '||balance::text||' жет.',E'\n' order by rn) into v_reply
   from (select row_number() over(order by balance desc,updated_at asc) rn,user_id,balance from public.rim_zladen_wallets order by balance desc limit 10) t;
  v_reply:='Топ балансов:'||E'\n'||coalesce(v_reply,'Пока пусто.');
 elsif v_command='trigger' and v_group.type='group' then
  if v_rank<4 then v_reply:='Настраивать триггеры могут только администраторы.';
  elsif lower(split_part(v_rest,' ',1))='list' then
   select string_agg(left(id::text,8)||' · '||name||' · '||event_type||' · '||action_type||' · '||case when is_enabled then 'вкл.' else 'выкл.' end,E'\n' order by priority,id)
    into v_reply from public.rim_zladen_triggers where conversation_id=new.conversation_id;
   v_reply:='Триггеры группы:'||E'\n'||coalesce(v_reply,'Пока нет триггеров. Добавить: триггер добавить название | содержит:текст | ответ:текст');
  elsif lower(split_part(v_rest,' ',1))='add' then
   v_args:=string_to_array(btrim(substr(v_rest,5)),'|');
   if coalesce(array_length(v_args,1),0)<>3 or btrim(v_args[1])='' or length(btrim(v_args[2]))<9 then
    v_reply:='Формат: триггер добавить название | содержит:фраза | ответ:текст ИЛИ жетоны:число. Триггер реагирует на новые сообщения.';
   else
    v_match:=btrim(v_args[2]);
    if split_part(v_match,':',1) not in ('contains','starts_with','equals') or strpos(v_match,':')=0 then v_reply:='Условие: contains:фраза, starts_with:начало или equals:текст.';
    elsif length(btrim(substr(v_match,strpos(v_match,':')+1)))<2 then v_reply:='Условие должно содержать не менее двух символов.';
    else
     if left(btrim(v_args[3]),6)='reply:' and length(btrim(substr(v_args[3],7)))>0 then
      v_action_type:='reply'; v_action_config:=jsonb_build_object('text',left(btrim(substr(v_args[3],7)),1000));
     elsif left(btrim(v_args[3]),6)='grant:' then
      begin v_action_points:=greatest(1,least(1000,substr(btrim(v_args[3]),7)::bigint)); exception when others then v_action_points:=0; end;
      if v_action_points<1 then v_reply:='Награда должна быть числом от 1 до 1000 жетонов.'; end if;
      v_action_type:='grant_points'; v_action_config:=jsonb_build_object('points',v_action_points);
     else v_reply:='Действие: reply:текст или grant:число (1–1000 жетонов).'; end if;
     if v_reply is null then
      insert into public.rim_zladen_triggers(conversation_id,name,event_type,condition,action_type,action_config,created_by)
      values(new.conversation_id,left(btrim(v_args[1]),80),'message',jsonb_build_object('match',split_part(v_match,':',1),'value',left(btrim(substr(v_match,strpos(v_match,':')+1)),160)),v_action_type,v_action_config,new.sender_id);
      v_reply:='Триггер создан. Посмотреть: триггер список. Он будет реагировать на новые сообщения, кроме команд самого бота.';
     end if;
    end if;
   end if;
  elsif lower(split_part(v_rest,' ',1))='join_add' then
   v_args:=string_to_array(btrim(substr(v_rest,9)),'|');
   if coalesce(array_length(v_args,1),0)<>2 or btrim(v_args[1])='' or left(btrim(v_args[2]),6)<>'reply:' or length(btrim(substr(v_args[2],7)))=0 then
    v_reply:='Формат: триггер приветствие название | ответ:приветствие. Триггер сработает при вступлении нового участника.';
   else
    insert into public.rim_zladen_triggers(conversation_id,name,event_type,condition,action_type,action_config,created_by)
    values(new.conversation_id,left(btrim(v_args[1]),80),'join','{}'::jsonb,'reply',jsonb_build_object('text',left(btrim(substr(v_args[2],7)),1000)),new.sender_id);
    v_reply:='Триггер вступления создан.';
   end if;
  elsif lower(split_part(v_rest,' ',1))='del' then
   if split_part(v_rest,' ',2) !~ '^[0-9a-fA-F]{8,32}$' then v_reply:='Укажи первые 8–32 шестнадцатеричных символа ID из команды «триггер список».';
   else
    select count(*) into v_rows from public.rim_zladen_triggers where conversation_id=new.conversation_id and id::text like lower(split_part(v_rest,' ',2))||'%';
    if v_rows=1 then delete from public.rim_zladen_triggers where conversation_id=new.conversation_id and id::text like lower(split_part(v_rest,' ',2))||'%'; v_reply:='Триггер удалён.';
    elsif v_rows>1 then v_reply:='Префикс неоднозначен. Укажи больше символов ID.';
    else v_reply:='Триггер с таким ID-префиксом не найден.'; end if;
   end if;
  else v_reply:='Управление: триггер список; триггер добавить название | содержит:фраза | ответ:текст; триггер удалить ID.';
  end if;
 end if;

 if v_command='' and v_group.type='group' then
  for v_trigger in select * from public.rim_zladen_triggers where conversation_id=new.conversation_id and event_type='message' and is_enabled order by priority,id limit 3 loop
   v_match:=coalesce(v_trigger.condition->>'match',''); v_action_text:=coalesce(v_trigger.condition->>'value','');
   if v_action_text<>'' and ((v_match='contains' and position(lower(v_action_text) in lower(new.body))>0) or (v_match='starts_with' and left(lower(new.body),length(v_action_text))=lower(v_action_text)) or (v_match='equals' and lower(btrim(new.body))=lower(v_action_text))) then
    if v_trigger.action_type='reply' then
     insert into public.chat_messages(conversation_id,sender_id,body,client_message_id)
     values(new.conversation_id,v_bot.bot_user_id,left(coalesce(v_trigger.action_config->>'text',''),4000),'zladen-trigger:'||v_trigger.id::text||':'||new.id::text)
     on conflict(sender_id,client_message_id) do nothing returning id into v_reply_id;
     insert into public.rim_zladen_trigger_logs(trigger_id,conversation_id,actor_id,action_type,result,details)
     values(v_trigger.id,new.conversation_id,new.sender_id,'reply',case when v_reply_id is null then 'duplicate' else 'executed' end,jsonb_build_object('message_id',new.id));
    elsif v_trigger.action_type='grant_points' then
     v_rows:=0; begin v_action_points:=greatest(0,least(1000,(v_trigger.action_config->>'points')::bigint)); exception when others then v_action_points:=0; end;
     if v_action_points>0 then
      insert into public.rim_zladen_trigger_claims(trigger_id,user_id,day_key) values(v_trigger.id,new.sender_id,v_day) on conflict do nothing;
      get diagnostics v_rows=row_count;
      if v_rows>0 then
       update public.rim_zladen_wallets set balance=balance+v_action_points,updated_at=now() where user_id=new.sender_id returning balance into v_balance;
       insert into public.rim_zladen_ledger(user_id,delta,balance_after,operation,operation_key,reason,conversation_id)
       values(new.sender_id,v_action_points,v_balance,'grant','zladen-trigger:'||v_trigger.id::text||':'||new.sender_id::text||':'||v_day::text,'Награда по триггеру: '||v_trigger.name,new.conversation_id);
      end if;
     end if;
     insert into public.rim_zladen_trigger_logs(trigger_id,conversation_id,actor_id,action_type,result,details)
     values(v_trigger.id,new.conversation_id,new.sender_id,'grant_points',case when v_rows>0 then 'executed' else 'daily_limit' end,jsonb_build_object('points',v_action_points));
    else
     insert into public.rim_zladen_trigger_logs(trigger_id,conversation_id,actor_id,action_type,result,details)
     values(v_trigger.id,new.conversation_id,new.sender_id,v_trigger.action_type,'matched',jsonb_build_object('message_id',new.id));
    end if;
   end if;
  end loop;
 end if;
 if v_reply is not null and v_reply<>'' then
  insert into public.chat_messages(conversation_id,sender_id,body,client_message_id)
  values(new.conversation_id,v_bot.bot_user_id,left(v_reply,4000),'zladen-game-economy:'||new.id::text)
  on conflict(sender_id,client_message_id) do nothing;
  update public.conversations set last_message_at=now() where id=new.conversation_id;
 end if;
 return new;
end; $function$;

CREATE OR REPLACE FUNCTION private.rim_zladen_handle_member_join_triggers()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'private'
AS $function$
declare v_group public.conversations%rowtype; v_bot public.rim_system_bot_registry%rowtype; v_trigger record; v_text text;
begin
 select * into v_group from public.conversations where id=new.conversation_id;
 if not found or v_group.type <> 'group' or private.rim_zladen_scope_is_excluded(v_group.e2e_mode, v_group.is_secret) then return new; end if;
 select * into v_bot from public.rim_system_bot_registry where bot_key='zladen' and is_active=true;
 if not found or v_bot.bot_user_id is null or new.user_id=v_bot.bot_user_id then return new; end if;
 if not exists(select 1 from public.conversation_members where conversation_id=new.conversation_id and user_id=v_bot.bot_user_id) then return new; end if;
 for v_trigger in select * from public.rim_zladen_triggers where conversation_id=new.conversation_id and event_type='join' and is_enabled order by priority,id limit 3 loop
  if v_trigger.action_type='reply' then
   v_text:=coalesce(v_trigger.action_config->>'text','');
   v_text:=replace(v_text,'{user_id}',new.user_id::text);
   v_text:=replace(v_text,'{conversation_id}',new.conversation_id::text);
   insert into public.chat_messages(conversation_id,sender_id,body,client_message_id)
   values(new.conversation_id,v_bot.bot_user_id,left(v_text,4000),'zladen-join-trigger:'||v_trigger.id::text||':'||new.user_id::text||':'||txid_current()::text)
   on conflict(sender_id,client_message_id) do nothing;
   insert into public.rim_zladen_trigger_logs(trigger_id,conversation_id,actor_id,action_type,result,details)
   values(v_trigger.id,new.conversation_id,new.user_id,'reply','executed',jsonb_build_object('event','join'));
  end if;
 end loop;
 return new;
end; $function$;

CREATE OR REPLACE FUNCTION private.rim_zladen_handle_menu_message()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'private'
AS $function$
declare v_bot public.rim_system_bot_registry%rowtype; v_group public.conversations%rowtype; v_token text; v_command text; v_reply text; v_rank integer:=0;
begin
  if not private.rim_zladen_is_command(new.body) then return new; end if;
 if new.sender_id is null or coalesce(new.body,'')='' then return new; end if;
 select * into v_bot from public.rim_system_bot_registry where bot_key='zladen' and is_active=true;
 if not found or v_bot.bot_user_id is null or new.sender_id=v_bot.bot_user_id then return new; end if;
 if not exists(select 1 from public.conversation_members where conversation_id=new.conversation_id and user_id=v_bot.bot_user_id) then return new; end if;
 select * into v_group from public.conversations where id=new.conversation_id;
 if not found or private.rim_zladen_scope_is_excluded(v_group.e2e_mode, v_group.is_secret) then return new; end if;
 if exists(select 1 from public.rim_system_bot_installs where user_id=new.sender_id and bot_key='zladen' and state in ('blocked','unsubscribed')) then return new; end if;
 v_token:=private.rim_zladen_command_token(new.body); v_command:=regexp_replace(v_token,'^[/!.]',''); v_command:=regexp_replace(v_command,'@'||coalesce(v_bot.username,'zladen_bot')||'$','');
 if v_command not in ('menu','zladen','возможности') then return new; end if;
 if v_group.type='group' then
  if v_group.created_by=new.sender_id then v_rank:=5;
  elsif exists(select 1 from public.conversation_members where conversation_id=new.conversation_id and user_id=new.sender_id and role in ('owner','admin')) then v_rank:=4;
  else select coalesce(max(rank),0) into v_rank from public.rim_zladen_chat_roles where conversation_id=new.conversation_id and user_id=new.sender_id; end if;
 end if;
 if v_group.type<>'group' then
  v_reply:='ЗЛЫДЯ • ЛИЧНЫЕ КОМАНДЫ'||E'\n'||'━━━━━━━━━━━━━━━━'||E'\n'||'профиль — моя анкета'||E'\n'||'кто UUID или @username — анкета пользователя'||E'\n'||'описание текст — описание'||E'\n'||'тег текст — тег'||E'\n'||'приватность публичный|участники|приватный'||E'\n'||'баланс — баланс жетонов'||E'\n'||'заметка название | текст — заметка'||E'\n'||'заметки — мои заметки'||E'\n'||'закладка UUID — закладка'||E'\n'||'закладки — список закладок'||E'\n'||'пинг — проверка связи'||E'\n'||'ид — идентификаторы переписки и аккаунта';
 else
  v_reply:='ЗЛЫДЯ • ПОМОЩНИК СООБЩЕСТВА'||E'\n'||'━━━━━━━━━━━━━━━━'||E'\n'||'ПРОФИЛЬ И СОЦИАЛЬНОЕ'||E'\n'||'профиль — моя анкета'||E'\n'||'кто UUID или @username — анкета участника'||E'\n'||'описание текст — описание'||E'\n'||'тег текст — тег'||E'\n'||'приватность публичный|участники|приватный'||E'\n'||'репутация [UUID] — репутация'||E'\n'||'награды — награды'||E'\n'||'━━━━━━━━━━━━━━━━'||E'\n'||'СООБЩЕСТВО'||E'\n'||'инфо — информация о группе'||E'\n'||'правила — правила'||E'\n'||'админы — администрация'||E'\n'||'статистика — статистика модерации'||E'\n'||'топ — рейтинг активности'||E'\n'||'жалоба @username причина — жалоба'||E'\n'||'опрос вопрос | вариант 1 | вариант 2 — голосование'||E'\n'||'голос ID номер — голос'||E'\n'||'результаты ID — результаты'||E'\n'||'━━━━━━━━━━━━━━━━'||E'\n'||'ЛИЧНЫЕ ИНСТРУМЕНТЫ'||E'\n'||'баланс — баланс жетонов'||E'\n'||'перевод @username количество — перевод'||E'\n'||'заметка название | текст — заметка'||E'\n'||'заметки — заметки'||E'\n'||'закладка UUID — сохранить сообщение'||E'\n'||'закладки — закладки';
  if v_rank>=4 then v_reply:=v_reply||E'\n'||'АДМИНИСТРИРОВАНИЕ'||E'\n'||'варн @username причина'||E'\n'||'предупреждения [@username]'||E'\n'||'снятьпредупреждения @username'||E'\n'||'мут @username минуты причина'||E'\n'||'размут @username'||E'\n'||'кик @username'||E'\n'||'бан @username причина'||E'\n'||'разбан @username'||E'\n'||'должность @username 1–4 название'||E'\n'||'выдатьнаграду @username merit_1…merit_8 причина'||E'\n'||'начислить @username количество причина'||E'\n'||'антиспам вкл|выкл'||E'\n'||'установитьправила текст'||E'\n'||'приветствие текст'||E'\n'||'команда имя ответ'||E'\n'||'удалитькоманду имя'; end if;
 end if;
 v_reply:=v_reply||E'\n\n'||'Примечание: бот не читает сообщения и не отвечает в переписках с обязательным E2E.';
 v_reply:=v_reply||E'\n\n'||'Команды вводятся обычными русскими словами, без слеша. Старый формат со слешем тоже поддерживается.';
v_reply:=v_reply||E'\n\n'||'Команды вводятся обычными русскими словами, без слеша. Старый формат со слешем тоже поддерживается.';
insert into public.chat_messages(conversation_id,sender_id,body,client_message_id) values(new.conversation_id,v_bot.bot_user_id,v_reply,'zladen-menu:'||new.id::text) on conflict(sender_id,client_message_id) do nothing;
 return new;
end; $function$;

CREATE OR REPLACE FUNCTION private.rim_zladen_handle_message()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'private'
AS $function$
declare
 v_bot public.rim_system_bot_registry%rowtype; v_group public.conversations%rowtype;
 v_command text; v_rest text; v_reply text; v_target uuid; v_minutes integer; v_reason text;
 v_actor_manager boolean:=false; v_target_count integer; v_rules text; v_custom text; v_username text;
begin
  if not private.rim_zladen_is_command(new.body) then return new; end if;
 if new.sender_id is null or coalesce(new.body,'')='' then return new; end if;
 select * into v_bot from public.rim_system_bot_registry where bot_key='zladen' and is_active=true;
 if not found or v_bot.bot_user_id is null or new.sender_id=v_bot.bot_user_id then return new; end if;
 if not exists(select 1 from public.conversation_members where conversation_id=new.conversation_id and user_id=v_bot.bot_user_id) then return new; end if;
 if exists(select 1 from public.rim_system_bot_installs where user_id=new.sender_id and bot_key='zladen' and state in ('blocked','unsubscribed')) then return new; end if;
 select * into v_group from public.conversations where id=new.conversation_id;
 if not found or private.rim_zladen_scope_is_excluded(v_group.e2e_mode, v_group.is_secret) then return new; end if;
 v_command:=private.rim_zladen_command_token(new.body);
 v_rest:=private.rim_zladen_command_rest(new.body);
 select (v_group.created_by=new.sender_id or exists(select 1 from public.conversation_members m where m.conversation_id=new.conversation_id and m.user_id=new.sender_id and m.role in ('owner','admin'))) into v_actor_manager;

 if v_command in ('/start','/help','/commands') then
  if v_group.type='group' then
   v_reply:='Злыдя — помощник группы.'||E'\n'||'правила — правила; инфо — информация; админы — администраторы; статистика — сводка.'||E'\n'||'Администраторам: установитьправила текст, приветствие текст, варн @username причина, предупреждения [@username], снятьпредупреждения @username, мут @username минуты причина, размут @username, кик @username, бан @username причина, разбан @username, команда имя ответ, удалитькоманду имя.';
  else v_reply:='Я Злыдя — системный помощник RIM.'||E'\n'||'Напиши «меню» для списка команд. Также доступны: пинг, ид, инфо.'; end if;
 elsif v_command='/ping' then v_reply:='На связи. Злыдя работает.';
 elsif v_command='/id' then v_reply:='ID переписки: '||new.conversation_id::text||E'\n'||'Твой RIM ID: '||new.sender_id::text;
 elsif v_command='/info' then
  select count(*) into v_target_count from public.conversation_members where conversation_id=new.conversation_id;
  v_reply:=coalesce(v_group.title,'Группа')||E'\n'||'Участников: '||v_target_count::text;
 elsif v_group.type='group' and v_command='/rules' then
  select rules_text into v_rules from public.rim_zladen_group_settings where conversation_id=new.conversation_id;
  v_reply:=coalesce(v_rules,'Правила пока не заданы администратором.');
 elsif v_group.type='group' and v_command='/admins' then
  select string_agg(coalesce(p.display_name,p.username,m.user_id::text),E'\n') into v_reply from public.conversation_members m left join public.profiles p on p.id=m.user_id where m.conversation_id=new.conversation_id and (m.user_id=v_group.created_by or m.role in ('owner','admin'));
  v_reply:=coalesce(v_reply,'Администраторы не найдены.');
 elsif v_group.type='group' and v_command='/stats' then
  select count(*) into v_target_count from public.conversation_members where conversation_id=new.conversation_id;
  v_reply:='Участников: '||v_target_count::text||E'\n';
  select count(*) into v_target_count from public.rim_zladen_warnings where conversation_id=new.conversation_id and active;
  v_reply:=v_reply||'Активных предупреждений: '||v_target_count::text||E'\n';
  select count(*) into v_target_count from public.rim_zladen_mutes where conversation_id=new.conversation_id and expires_at>now();
  v_reply:=v_reply||'Активных ограничений: '||v_target_count::text;
 elsif v_group.type='group' and v_command='/setrules' then
  if not v_actor_manager then v_reply:='Команда доступна только администраторам.';
  elsif length(v_rest)<3 or length(v_rest)>4000 then v_reply:='Укажи текст правил (3–4000 символов).';
  else
   insert into public.rim_zladen_group_settings(conversation_id,rules_text,updated_by) values(new.conversation_id,v_rest,new.sender_id)
   on conflict(conversation_id) do update set rules_text=excluded.rules_text,updated_by=excluded.updated_by,updated_at=now();
   v_reply:='Правила группы обновлены.';
   insert into public.rim_zladen_audit(conversation_id,actor_id,action,details) values(new.conversation_id,new.sender_id,'set_rules',jsonb_build_object('length',length(v_rest)));
  end if;
 elsif v_group.type='group' and v_command='/setwelcome' then
  if not v_actor_manager then v_reply:='Команда доступна только администраторам.';
  elsif length(v_rest)<3 or length(v_rest)>1000 then v_reply:='Укажи текст приветствия (3–1000 символов).';
  else
   insert into public.rim_zladen_group_settings(conversation_id,welcome_text,updated_by) values(new.conversation_id,v_rest,new.sender_id)
   on conflict(conversation_id) do update set welcome_text=excluded.welcome_text,welcome_enabled=true,updated_by=excluded.updated_by,updated_at=now();
   v_reply:='Приветствие группы обновлено.';
   insert into public.rim_zladen_audit(conversation_id,actor_id,action,details) values(new.conversation_id,new.sender_id,'set_welcome',jsonb_build_object('length',length(v_rest)));
  end if;
 elsif v_group.type='group' and v_command in ('/warn','/warnings','/clearwarns','/mute','/unmute','/kick','/ban','/unban') then
  if v_command='/warnings' and v_rest='' then v_target:=new.sender_id;
  else begin v_target:=nullif(split_part(v_rest,' ',1),'')::uuid; exception when others then v_target:=null; end; end if;
  if v_target is null then v_reply:='Укажи корректный ID участника. Свой ID можно получить командой «ид».';
  elsif v_command='/warnings' and v_target<>new.sender_id and not v_actor_manager then v_reply:='Посмотреть предупреждения другого участника может только администратор.';
  elsif v_command='/warnings' then select count(*) into v_target_count from public.rim_zladen_warnings where conversation_id=new.conversation_id and user_id=v_target and active; v_reply:='Активных предупреждений: '||v_target_count::text;
  elsif not v_actor_manager then v_reply:='Команды модерации доступны только администраторам.';
  elsif v_command<>'/unban' and not exists(select 1 from public.conversation_members where conversation_id=new.conversation_id and user_id=v_target) then v_reply:='Участник не найден в этой группе.';
  elsif v_target=new.sender_id or v_target=v_group.created_by or exists(select 1 from public.conversation_members where conversation_id=new.conversation_id and user_id=v_target and role in ('owner','admin')) then v_reply:='Нельзя применить это действие к себе, владельцу или администратору.';
  elsif v_command='/warn' then
   v_reason:=coalesce(nullif(btrim(regexp_replace(v_rest,'^[^ ]+[ ]*','')),''),'Причина не указана');
   insert into public.rim_zladen_warnings(conversation_id,user_id,moderator_id,reason) values(new.conversation_id,v_target,new.sender_id,left(v_reason,500));
   select count(*) into v_target_count from public.rim_zladen_warnings where conversation_id=new.conversation_id and user_id=v_target and active;
   v_reply:='Предупреждение выдано. Всего активных: '||v_target_count::text;
   insert into public.rim_zladen_audit(conversation_id,actor_id,action,target_user_id,details) values(new.conversation_id,new.sender_id,'warn',v_target,jsonb_build_object('reason',left(v_reason,500)));
  elsif v_command='/clearwarns' then
   update public.rim_zladen_warnings set active=false,cleared_at=now(),cleared_by=new.sender_id where conversation_id=new.conversation_id and user_id=v_target and active;
   get diagnostics v_target_count=row_count;
   v_reply:='Снято предупреждений: '||v_target_count::text;
   insert into public.rim_zladen_audit(conversation_id,actor_id,action,target_user_id) values(new.conversation_id,new.sender_id,'clear_warnings',v_target);
  elsif v_command='/mute' then
   begin v_minutes:=split_part(v_rest,' ',2)::integer; exception when others then v_minutes:=null; end;
   if v_minutes is null or v_minutes<1 or v_minutes>10080 then v_reply:='Формат: мут @username минуты причина (1–10080).';
   else
    v_reason:=coalesce(nullif(btrim(regexp_replace(v_rest,'^[^ ]+[ ]+[^ ]+[ ]*','')),''),'Причина не указана');
    insert into public.rim_zladen_mutes(conversation_id,user_id,muted_by,reason,expires_at) values(new.conversation_id,v_target,new.sender_id,left(v_reason,500),now()+make_interval(mins=>v_minutes))
    on conflict(conversation_id,user_id) do update set muted_by=excluded.muted_by,reason=excluded.reason,expires_at=excluded.expires_at,created_at=now();
    v_reply:='Ограничение отправки сообщений установлено на '||v_minutes::text||' мин.';
    insert into public.rim_zladen_audit(conversation_id,actor_id,action,target_user_id,details) values(new.conversation_id,new.sender_id,'mute',v_target,jsonb_build_object('minutes',v_minutes,'reason',left(v_reason,500)));
   end if;
  elsif v_command='/unmute' then
   delete from public.rim_zladen_mutes where conversation_id=new.conversation_id and user_id=v_target;
   v_reply:='Ограничение снято (если оно было активно).';
   insert into public.rim_zladen_audit(conversation_id,actor_id,action,target_user_id) values(new.conversation_id,new.sender_id,'unmute',v_target);
  elsif v_command='/kick' then
   delete from public.conversation_members where conversation_id=new.conversation_id and user_id=v_target;
   v_reply:='Участник исключён из группы.';
   insert into public.rim_zladen_audit(conversation_id,actor_id,action,target_user_id) values(new.conversation_id,new.sender_id,'kick',v_target);
  elsif v_command='/ban' then
   v_reason:=coalesce(nullif(btrim(regexp_replace(v_rest,'^[^ ]+[ ]*','')),''),'Причина не указана');
   insert into public.rim_zladen_bans(conversation_id,user_id,banned_by,reason) values(new.conversation_id,v_target,new.sender_id,left(v_reason,500))
   on conflict(conversation_id,user_id) do update set banned_by=excluded.banned_by,reason=excluded.reason,created_at=now();
   delete from public.conversation_members where conversation_id=new.conversation_id and user_id=v_target;
   v_reply:='Участник заблокирован в группе и исключён.';
   insert into public.rim_zladen_audit(conversation_id,actor_id,action,target_user_id,details) values(new.conversation_id,new.sender_id,'ban',v_target,jsonb_build_object('reason',left(v_reason,500)));
  elsif v_command='/unban' then
   delete from public.rim_zladen_bans where conversation_id=new.conversation_id and user_id=v_target;
   v_reply:='Блокировка в группе снята. Для возвращения участника добавьте его снова.';
   insert into public.rim_zladen_audit(conversation_id,actor_id,action,target_user_id) values(new.conversation_id,new.sender_id,'unban',v_target);
  end if;
 elsif v_group.type='group' and v_command='/command' then
  if not v_actor_manager then v_reply:='Команда доступна только администраторам.';
  else
   v_username:=lower(split_part(v_rest,' ',1)); v_custom:=btrim(substr(v_rest,length(v_username)+2));
   if v_username !~ '^[a-z0-9_]{2,24}$' or v_custom='' or length(v_custom)>1500 then v_reply:='Формат: команда имя текст ответа.';
   else
    insert into public.rim_zladen_custom_commands(conversation_id,command,response,created_by) values(new.conversation_id,v_username,v_custom,new.sender_id)
    on conflict(conversation_id,command) do update set response=excluded.response,created_by=excluded.created_by,updated_at=now();
    v_reply:='Команда «'||v_username||'» сохранена.';
   end if;
  end if;
 elsif v_group.type='group' and v_command='/delcommand' then
  if not v_actor_manager then v_reply:='Команда доступна только администраторам.';
  else v_username:=lower(split_part(v_rest,' ',1)); delete from public.rim_zladen_custom_commands where conversation_id=new.conversation_id and command=v_username; v_reply:='Команда удалена (если существовала).'; end if;
 elsif v_group.type='group' and v_command ~ '^/[a-z0-9_]{2,24}$' then
  select response into v_custom from public.rim_zladen_custom_commands where conversation_id=new.conversation_id and command=substr(v_command,2);
  v_reply:=v_custom;
 end if;

 if v_reply is not null and length(v_reply)>0 then
  insert into public.chat_messages(conversation_id,sender_id,body,client_message_id) values(new.conversation_id,v_bot.bot_user_id,left(v_reply,4000),'zladen-command:'||new.id::text)
  on conflict(sender_id,client_message_id) do nothing;
  update public.conversations set last_message_at=now() where id=new.conversation_id;
 end if;
 return new;
end; $function$;

CREATE OR REPLACE FUNCTION private.rim_zladen_handle_social_games()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'private'
AS $function$
declare
  v_bot public.rim_system_bot_registry%rowtype;
  v_group public.conversations%rowtype;
  v_token text;
  v_command text;
  v_rest text;
  v_reply text;
  v_game text;
  v_sides integer;
  v_min bigint;
  v_max bigint;
  v_options text[];
  v_choice text;
  v_members uuid[];
  v_target uuid;
  v_lookup text;
  v_name text;
  v_name_two text;
  v_count bigint;
  v_lines text;
begin
  if not private.rim_zladen_is_command(new.body) then return new; end if;
  if new.sender_id is null or coalesce(new.body,'')='' then return new; end if;
  select * into v_bot from public.rim_system_bot_registry where bot_key='zladen' and is_active=true;
  if not found or v_bot.bot_user_id is null or new.sender_id=v_bot.bot_user_id then return new; end if;
  if not exists(select 1 from public.conversation_members where conversation_id=new.conversation_id and user_id=v_bot.bot_user_id) then return new; end if;
  select * into v_group from public.conversations where id=new.conversation_id;
  if not found or v_group.type <> 'group' or private.rim_zladen_scope_is_excluded(v_group.e2e_mode, v_group.is_secret) then return new; end if;
  if exists(select 1 from public.rim_system_bot_installs where user_id=new.sender_id and bot_key='zladen' and state in ('blocked','unsubscribed')) then return new; end if;

  v_token:=private.rim_zladen_command_token(new.body);
  if v_token !~ '^[/!.]' then return new; end if;
  v_command:=regexp_replace(v_token,'^[/!.]','');
  v_command:=regexp_replace(v_command,'@'||coalesce(v_bot.username,'zladen_bot')||'$','');
  v_rest:=private.rim_zladen_command_rest(new.body);

  if v_command in ('games','игры') then
    v_reply:='Мини-игры Злыди (без ставок и денежных призов):'||E'\n'||
      '/roll или /dice [число граней 2–1000] — бросить кубик'||E'\n'||
      '/golden_dice — бросить два золотых кубика'||E'\n'||
      '/random [от] [до] — случайное число'||E'\n'||
      '/choose вариант 1 | вариант 2 — выбрать вариант'||E'\n'||
      '/yesno вопрос — случайный игровой ответ'||E'\n'||
      '/percent текст — случайный процент, только ради развлечения'||E'\n'||
      '/who — выбрать участника'||E'\n'||
      '/pair — случайно объединить двух участников в команду'||E'\n'||
      '/pair_all — случайно выбрать пару участников'||E'\n'||
      '/ping — проверить, отвечает ли Злыдя'||E'\n'||
      '/game_stats и /game_top — статистика игр'||E'\n'||
      'Действия: обними, погладь, чай, дайпять, рукопожатие, поздравь, похвали, извинись @username.';
    v_game:=null;

  elsif v_command in ('roll','dice','кубы','куб') then
    begin v_sides:=coalesce(nullif(split_part(v_rest,' ',1),''),'6')::integer; exception when others then v_sides:=0; end;
    if v_sides<2 or v_sides>1000 then v_reply:='Формат: брось или кубик [число граней от 2 до 1000].';
    else v_reply:='🎲 Выпало: '||(floor(random()*v_sides)::integer+1)::text||' из '||v_sides::text||'.'; v_game:='roll'; end if;

  elsif v_command='golden_dice' then
    v_sides:=floor(random()*6)::integer+1;
    v_count:=floor(random()*6)::integer+1;
    v_reply:='✨ Золотые кубы: '||v_sides::text||' + '||v_count::text||' = '||(v_sides+v_count)::text||'.';
    v_game:='golden_dice';

  elsif v_command='random' then
    begin v_min:=coalesce(nullif(split_part(v_rest,' ',1),''),'1')::bigint; v_max:=coalesce(nullif(split_part(v_rest,' ',2),''),'100')::bigint; exception when others then v_min:=0; v_max:=-1; end;
    if v_min<0 or v_max<v_min or v_max>1000000 or v_max-v_min>1000000 then v_reply:='Формат: рандом [от 0] [до 1000000].';
    else v_reply:='🎯 Случайное число: '||(v_min+floor(random()*(v_max-v_min+1))::bigint)::text; v_game:='random'; end if;

  elsif v_command='choose' then
    v_options:=string_to_array(v_rest,'|');
    if coalesce(array_length(v_options,1),0)<2 or array_length(v_options,1)>10 or exists(select 1 from unnest(v_options) as opt(value) where btrim(value)='') then v_reply:='Формат: выбери вариант 1 | вариант 2 (от 2 до 10 непустых вариантов).';
    else v_choice:=btrim(v_options[1+floor(random()*array_length(v_options,1))::integer]); v_reply:='🎯 Выбор Злыди: «'||left(v_choice,180)||'»'; v_game:='choose'; end if;

  elsif v_command='yesno' then
    v_options:=array['Да','Скорее да','Пока неясно','Скорее нет','Нет'];
    v_reply:='🎱 Игровой ответ: '||v_options[1+floor(random()*array_length(v_options,1))::integer]||'. Это случайная игра, не совет для важных решений.';
    v_game:='yesno';

  elsif v_command='percent' then
    v_reply:='🎲 Случайное значение: '||floor(random()*101)::integer::text||'%. Только развлекательный генератор, не прогноз.';
    if v_rest<>'' then v_reply:=left(v_reply||E'\n'||left(v_rest,120),300); end if;
    v_game:='percent';

  elsif v_command='who' then
    select array_agg(m.user_id order by random()) into v_members from public.conversation_members m where m.conversation_id=new.conversation_id and m.user_id<>v_bot.bot_user_id;
    if coalesce(array_length(v_members,1),0)=0 then v_reply:='В группе пока некого выбрать.';
    else select coalesce(p.display_name,p.username,'Участник') into v_name from public.profiles p where p.id=v_members[1]; v_reply:='🎯 Случайный участник: '||coalesce(v_name,'Участник')||'.'; v_game:='who'; end if;

  elsif v_command='pair' then
    select array_agg(m.user_id order by random()) into v_members from public.conversation_members m where m.conversation_id=new.conversation_id and m.user_id<>v_bot.bot_user_id;
    if coalesce(array_length(v_members,1),0)<2 then v_reply:='Для случайной команды нужны хотя бы два участника.';
    else
      select coalesce(p.display_name,p.username,'Участник') into v_name from public.profiles p where p.id=v_members[1];
      select coalesce(p.display_name,p.username,'Участник') into v_name_two from public.profiles p where p.id=v_members[2];
      v_reply:='🤝 Случайная команда: '||coalesce(v_name,'Участник')||' + '||coalesce(v_name_two,'Участник')||'.'; v_game:='pair';
    end if;

  elsif v_command='pair_all' then
    select array_agg(m.user_id order by random()) into v_members
    from public.conversation_members m
    where m.conversation_id=new.conversation_id and m.user_id<>v_bot.bot_user_id;
    if coalesce(array_length(v_members,1),0)<2 then
      v_reply:='Для пейринга нужны хотя бы два участника.';
    else
      select coalesce(p.display_name,p.username,'Участник') into v_name from public.profiles p where p.id=v_members[1];
      select coalesce(p.display_name,p.username,'Участник') into v_name_two from public.profiles p where p.id=v_members[2];
      v_reply:='💞 Случайный общий пейринг: '||coalesce(v_name,'Участник')||' + '||coalesce(v_name_two,'Участник')||'.';
      v_game:='pair_all';
    end if;

  elsif v_command='ping' then
    v_reply:='🏓 Понг! Злыдя на связи.';
    v_game:='ping';

  elsif v_command='say' then
    if length(v_rest) not between 1 and 1000 then v_reply:='Формат: сказать текст (1–1000 символов).';
    else v_reply:='Злыдя передаёт сообщение:'||E'\n'||'«'||v_rest||'»'; v_game:='say'; end if;

  elsif v_command in ('highfive','handshake','congrats','praise','apologize','hug','pat','tea') then
    v_lookup:=regexp_replace(split_part(v_rest,' ',1),'^@','');
    begin v_target:=v_lookup::uuid; exception when others then select p.id into v_target from public.profiles p where lower(p.username)=lower(v_lookup) limit 1; end;
    if v_target is null or not exists(select 1 from public.conversation_members m where m.conversation_id=new.conversation_id and m.user_id=v_target) then v_reply:='Укажи участника группы через @username.';
    elsif v_target=new.sender_id then v_reply:='Выбери другого участника группы.';
    else
      select coalesce(p.display_name,p.username,'Участник') into v_name from public.profiles p where p.id=v_target;
      v_reply:=case v_command
        when 'highfive' then '🙌 Злыдя передаёт пять: '
        when 'handshake' then '🤝 Злыдя предлагает рукопожатие: '
        when 'congrats' then '🎉 Злыдя поздравляет: '
        when 'praise' then '⭐ Злыдя хвалит: '
        when 'hug' then '🤗 Злыдя обнимает: '
        when 'pat' then '🐾 Злыдя гладит по голове: '
        when 'tea' then '🍵 Злыдя приглашает на чай: '
        else '📝 Злыдя передаёт извинение: '
      end||coalesce(v_name,'Участник')||'.';
      v_game:='social';
    end if;

  elsif v_command='game_stats' then
    select count(*) into v_count from public.rim_zladen_game_events where conversation_id=new.conversation_id and user_id=new.sender_id;
    v_reply:='Твоя игровая активность в этой группе: '||v_count::text||' команд.';
    v_game:=null;

  elsif v_command='game_top' then
    select string_agg(rn::text||'. '||display_name||' — '||games::text,E'\n' order by rn) into v_lines
    from (select row_number() over(order by count(*) desc,min(e.created_at)) rn,coalesce(p.display_name,p.username,'Участник') display_name,count(*) games
      from public.rim_zladen_game_events e left join public.profiles p on p.id=e.user_id
      where e.conversation_id=new.conversation_id group by e.user_id,p.display_name,p.username order by count(*) desc limit 10) ranked;
    v_reply:='Топ игровой активности:'||E'\n'||coalesce(v_lines,'Пока нет результатов.');
    v_game:=null;
  else return new;
  end if;

  if v_game in ('roll','golden_dice','random','choose','yesno','percent','who','pair','pair_all','ping','social','say') then
    insert into public.rim_zladen_game_events(conversation_id,user_id,game_key) values(new.conversation_id,new.sender_id,v_game);
  end if;
  if v_reply is not null and v_reply<>'' then
    insert into public.chat_messages(conversation_id,sender_id,body,client_message_id)
    values(new.conversation_id,v_bot.bot_user_id,left(v_reply,3000),'zladen-social:'||new.id::text)
    on conflict(sender_id,client_message_id) do nothing;
    update public.conversations set last_message_at=now() where id=new.conversation_id;
  end if;
  return new;
end; $function$;

CREATE OR REPLACE FUNCTION private.rim_zladen_track_member_message()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'private'
AS $function$
declare
 v_group public.conversations%rowtype;
begin
 if new.sender_id is null then return new; end if;
 select * into v_group from public.conversations where id=new.conversation_id and type='group';
 if not found or private.rim_zladen_scope_is_excluded(v_group.e2e_mode, v_group.is_secret) then return new; end if;
 insert into public.rim_zladen_chat_member_stats(conversation_id,user_id,message_count,first_message_at,last_message_at)
 values(new.conversation_id,new.sender_id,1,now(),now())
 on conflict(conversation_id,user_id) do update set message_count=public.rim_zladen_chat_member_stats.message_count+1,last_message_at=now();
 return new;
end; $function$;

CREATE OR REPLACE FUNCTION public.rim_zladen_get_group_analytics(p_conversation_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'private', 'auth'
AS $function$
declare
  v_actor uuid := auth.uid();
  v_bot_id uuid;
  v_creator uuid;
  v_type text;
  v_e2e text;
  v_is_secret boolean;
  v_role text;
begin
  if v_actor is null then
    raise exception using errcode='28000', message='Authentication required';
  end if;

  select type,created_by,e2e_mode,is_secret
    into v_type,v_creator,v_e2e,v_is_secret
  from public.conversations
  where id=p_conversation_id;

  if not found or v_type<>'group' then
    raise exception using errcode='22023', message='A group conversation is required';
  end if;
  if private.rim_zladen_scope_is_excluded(v_e2e, v_is_secret) then
    raise exception using errcode='42501', message='Analytics are unavailable for private conversations';
  end if;

  select role into v_role
  from public.conversation_members
  where conversation_id=p_conversation_id and user_id=v_actor;

  if v_creator is distinct from v_actor and coalesce(v_role,'') not in ('owner','admin') then
    raise exception using errcode='42501', message='Only group owners and administrators can view analytics';
  end if;

  select bot_user_id into v_bot_id
  from public.rim_system_bot_registry
  where bot_key='zladen' and is_active=true
  limit 1;

  return jsonb_build_object(
    'generated_at',now(),
    'member_count',coalesce((
      select count(*) from public.conversation_members
      where conversation_id=p_conversation_id and user_id is distinct from v_bot_id
    ),0),
    'message_count',coalesce((
      select sum(message_count) from public.rim_zladen_chat_member_stats
      where conversation_id=p_conversation_id and user_id is distinct from v_bot_id
    ),0),
    'active_members_7d',coalesce((
      select count(*) from public.rim_zladen_chat_member_stats
      where conversation_id=p_conversation_id and user_id is distinct from v_bot_id
        and last_message_at >= now()-interval '7 days'
    ),0),
    'active_warnings',coalesce((
      select count(*) from public.rim_zladen_warnings
      where conversation_id=p_conversation_id and active=true
    ),0),
    'active_mutes',coalesce((
      select count(*) from public.rim_zladen_mutes
      where conversation_id=p_conversation_id and expires_at>now()
    ),0),
    'active_bans',coalesce((
      select count(*) from public.rim_zladen_bans
      where conversation_id=p_conversation_id
    ),0),
    'moderation_actions',coalesce((
      select count(*) from public.rim_zladen_audit
      where conversation_id=p_conversation_id
    ),0),
    'top_members',coalesce((
      select jsonb_agg(jsonb_build_object(
        'user_id',t.user_id,
        'username',t.username,
        'display_name',t.display_name,
        'message_count',t.message_count,
        'last_message_at',t.last_message_at
      ) order by t.message_count desc,t.last_message_at desc)
      from (
        select s.user_id,p.username,
          coalesce(nullif(p.display_name,''),p.username,'Участник') as display_name,
          s.message_count,s.last_message_at
        from public.rim_zladen_chat_member_stats s
        left join public.profiles p on p.id=s.user_id
        where s.conversation_id=p_conversation_id and s.user_id is distinct from v_bot_id
        order by s.message_count desc,s.last_message_at desc
        limit 5
      ) t
    ),'[]'::jsonb),
    'recent_actions',coalesce((
      select jsonb_agg(jsonb_build_object(
        'action',a.action,
        'actor_id',a.actor_id,
        'target_user_id',a.target_user_id,
        'created_at',a.created_at
      ) order by a.created_at desc)
      from (
        select action,actor_id,target_user_id,created_at
        from public.rim_zladen_audit
        where conversation_id=p_conversation_id
        order by created_at desc
        limit 8
      ) a
    ),'[]'::jsonb)
  );
end;
$function$;
