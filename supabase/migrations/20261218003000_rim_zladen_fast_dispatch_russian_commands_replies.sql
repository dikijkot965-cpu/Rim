-- RIM Zladen: fast-path dispatch, natural Russian moderation and threaded replies.
-- Additive migration. E2E-required conversations remain excluded by both handlers.
create or replace function private.rim_zladen_handle_message()
returns trigger language plpgsql security definer set search_path=pg_catalog,public,private as $$
declare
  v_bot public.rim_system_bot_registry%rowtype;
  v_group public.conversations%rowtype;
  v_command text;
  v_rest text;
  v_reply text;
  v_target uuid;
  v_minutes integer;
  v_reason text;
  v_actor_manager boolean := false;
  v_target_count integer;
  v_rules text;
  v_custom text;
  v_username text;
begin
  -- Fast path: ordinary conversation must not pay the cost of the command dispatcher.
  if new.sender_id is null or coalesce(new.body,'')='' then return new; end if;
  if left(ltrim(new.body),1) not in ('/','!','.')
     and lower(btrim(new.body)) !~ '^(бан|мут|кик|разбан|размут|варн|предупреждение|предупреждения|помощь|злыдя)([[:space:]]|$)' then
    return new;
  end if;
  select * into v_bot from public.rim_system_bot_registry where bot_key='zladen' and is_active=true;
  if not found or v_bot.bot_user_id is null or new.sender_id=v_bot.bot_user_id then return new; end if;
  if not exists(select 1 from public.conversation_members where conversation_id=new.conversation_id and user_id=v_bot.bot_user_id) then return new; end if;
  if exists(select 1 from public.rim_system_bot_installs where user_id=new.sender_id and bot_key='zladen' and state in ('blocked','unsubscribed')) then return new; end if;

  select * into v_group from public.conversations where id=new.conversation_id;
  if not found then return new; end if;
  -- The bot must never inspect plaintext or inject plaintext replies into an E2E scope.
  if coalesce(v_group.e2e_mode,'off')='required' then return new; end if;
  v_command := regexp_replace(lower(split_part(btrim(new.body),' ',1)),'@zladen_bot$','');
  v_rest := btrim(substr(btrim(new.body),length(split_part(btrim(new.body),' ',1))+1));
  -- Natural Russian moderation language; legacy slash aliases remain accepted.
  case v_command
    when 'бан' then v_command := '/ban';
    when 'разбан' then v_command := '/unban';
    when 'мут' then v_command := '/mute';
    when 'размут' then v_command := '/unmute';
    when 'кик' then v_command := '/kick';
    when 'варн' then v_command := '/warn';
    when 'предупреждение' then v_command := '/warn';
    when 'предупреждения' then v_command := '/warnings';
    when 'помощь' then v_command := '/help';
    when 'злыдя' then v_command := '/help';
    else null;
  end case;
  select (v_group.created_by=new.sender_id or exists(
    select 1 from public.conversation_members m where m.conversation_id=new.conversation_id
      and m.user_id=new.sender_id and m.role in ('owner','admin')
  )) into v_actor_manager;

  if v_command in ('/start','/help','/commands') then
    if v_group.type='group' then
      v_reply := 'Злыдя — помощник группы.'||E'\n'||
        '/rules — правила; /info — информация; /admins — администраторы; /stats — статистика.'||E'\n'||
        'Администраторам: /setrules текст, /setwelcome текст, /warn UUID причина, /warnings [UUID], /clearwarns UUID, /mute UUID минуты причина, /unmute UUID, /kick UUID, /ban UUID причина, /unban UUID, /command имя ответ, /delcommand имя.';
    else
      v_reply := 'Я Злыдя — системный помощник РИМа.'||E'\n'||'/start, /help, /commands, /ping, /id, /info.';
    end if;
  elsif v_command='/ping' then
    v_reply := 'На связи. Злыдя работает.';
  elsif v_command='/id' then
    v_reply := 'ID переписки: '||new.conversation_id::text||E'\n'||'Твой RIM ID: '||new.sender_id::text;
  elsif v_command='/info' then
    select count(*) into v_target_count from public.conversation_members where conversation_id=new.conversation_id;
    v_reply := coalesce(v_group.title,'Группа')||E'\n'||'Участников: '||v_target_count::text;
  elsif v_group.type='group' and v_command='/rules' then
    select rules_text into v_rules from public.rim_zladen_group_settings where conversation_id=new.conversation_id;
    v_reply := coalesce(v_rules,'Правила пока не заданы администратором.');
  elsif v_group.type='group' and v_command='/admins' then
    select string_agg(coalesce(p.display_name,p.username,m.user_id::text),E'\n') into v_reply
      from public.conversation_members m left join public.profiles p on p.id=m.user_id
      where m.conversation_id=new.conversation_id and (m.user_id=v_group.created_by or m.role in ('owner','admin'));
    v_reply := coalesce(v_reply,'Администраторы не найдены.');
  elsif v_group.type='group' and v_command='/stats' then
    select count(*) into v_target_count from public.conversation_members where conversation_id=new.conversation_id;
    v_reply := 'Участников: '||v_target_count::text||E'\n';
    select count(*) into v_target_count from public.rim_zladen_warnings where conversation_id=new.conversation_id and active;
    v_reply := v_reply||'Активных предупреждений: '||v_target_count::text||E'\n';
    select count(*) into v_target_count from public.rim_zladen_mutes where conversation_id=new.conversation_id and expires_at>now();
    v_reply := v_reply||'Активных ограничений: '||v_target_count::text;
  elsif v_group.type='group' and v_command='/setrules' then
    if not v_actor_manager then v_reply := 'Команда доступна только администраторам.';
    elsif length(v_rest)<3 or length(v_rest)>4000 then v_reply := 'Укажи текст правил (3–4000 символов).';
    else
      insert into public.rim_zladen_group_settings(conversation_id,rules_text,updated_by)
      values(new.conversation_id,v_rest,new.sender_id)
      on conflict(conversation_id) do update set rules_text=excluded.rules_text,updated_by=excluded.updated_by,updated_at=now();
      v_reply := 'Правила группы обновлены.';
      insert into public.rim_zladen_audit(conversation_id,actor_id,action,details) values(new.conversation_id,new.sender_id,'set_rules',jsonb_build_object('length',length(v_rest)));
    end if;
  elsif v_group.type='group' and v_command='/setwelcome' then
    if not v_actor_manager then v_reply := 'Команда доступна только администраторам.';
    elsif length(v_rest)<3 or length(v_rest)>1000 then v_reply := 'Укажи текст приветствия (3–1000 символов).';
    else
      insert into public.rim_zladen_group_settings(conversation_id,welcome_text,updated_by)
      values(new.conversation_id,v_rest,new.sender_id)
      on conflict(conversation_id) do update set welcome_text=excluded.welcome_text,welcome_enabled=true,updated_by=excluded.updated_by,updated_at=now();
      v_reply := 'Приветствие группы обновлено.';
      insert into public.rim_zladen_audit(conversation_id,actor_id,action,details) values(new.conversation_id,new.sender_id,'set_welcome',jsonb_build_object('length',length(v_rest)));
    end if;
  elsif v_group.type='group' and v_command in ('/warn','/warnings','/clearwarns','/mute','/unmute','/kick','/ban','/unban') then
    if v_command='/warnings' and v_rest='' then v_target := new.sender_id;
    else
      begin
        v_target := nullif(split_part(v_rest,' ',1),'')::uuid;
      exception when others then
        select p.id into v_target
          from public.profiles p
         where lower(p.username)=lower(regexp_replace(split_part(v_rest,' ',1),'^@',''))
         limit 1;
      end;
    end if;
    if v_target is null then v_reply := 'Нужен корректный UUID участника. Используй /id для своего ID.';
    elsif v_command='/warnings' and v_target<>new.sender_id and not v_actor_manager then v_reply := 'Посмотреть предупреждения другого участника может только администратор.';
    elsif v_command='/warnings' then
      select count(*) into v_target_count from public.rim_zladen_warnings where conversation_id=new.conversation_id and user_id=v_target and active;
      v_reply := 'Активных предупреждений: '||v_target_count::text;
    elsif not v_actor_manager then v_reply := 'Команды модерации доступны только администраторам.';
    elsif v_command<>'/unban' and not exists(select 1 from public.conversation_members where conversation_id=new.conversation_id and user_id=v_target) then v_reply := 'Участник не найден в этой группе.';
    elsif v_target=new.sender_id or v_target=v_group.created_by or exists(select 1 from public.conversation_members where conversation_id=new.conversation_id and user_id=v_target and role in ('owner','admin')) then v_reply := 'Нельзя применить это действие к себе, владельцу или администратору.';
    elsif v_command='/warn' then
      v_reason := coalesce(nullif(btrim(regexp_replace(v_rest,'^[^ ]+[ ]*','')),''),'Причина не указана');
      insert into public.rim_zladen_warnings(conversation_id,user_id,moderator_id,reason) values(new.conversation_id,v_target,new.sender_id,left(v_reason,500));
      select count(*) into v_target_count from public.rim_zladen_warnings where conversation_id=new.conversation_id and user_id=v_target and active;
      v_reply := 'Предупреждение выдано. Всего активных: '||v_target_count::text;
      insert into public.rim_zladen_audit(conversation_id,actor_id,action,target_user_id,details) values(new.conversation_id,new.sender_id,'warn',v_target,jsonb_build_object('reason',left(v_reason,500)));
    elsif v_command='/clearwarns' then
      update public.rim_zladen_warnings set active=false,cleared_at=now(),cleared_by=new.sender_id where conversation_id=new.conversation_id and user_id=v_target and active;
      get diagnostics v_target_count = row_count;
      v_reply := 'Снято предупреждений: '||v_target_count::text;
      insert into public.rim_zladen_audit(conversation_id,actor_id,action,target_user_id) values(new.conversation_id,new.sender_id,'clear_warnings',v_target);
    elsif v_command='/mute' then
      begin v_minutes := split_part(v_rest,' ',2)::integer; exception when others then v_minutes := null; end;
      if v_minutes is null or v_minutes<1 or v_minutes>10080 then v_reply := 'Формат: /mute UUID минуты причина (1–10080).';
      else
        v_reason := coalesce(nullif(btrim(regexp_replace(v_rest,'^[^ ]+[ ]+[^ ]+[ ]*','')),''),'Причина не указана');
        insert into public.rim_zladen_mutes(conversation_id,user_id,muted_by,reason,expires_at)
        values(new.conversation_id,v_target,new.sender_id,left(v_reason,500),now()+make_interval(mins=>v_minutes))
        on conflict(conversation_id,user_id) do update set muted_by=excluded.muted_by,reason=excluded.reason,expires_at=excluded.expires_at,created_at=now();
        v_reply := 'Ограничение отправки сообщений установлено на '||v_minutes::text||' мин.';
        insert into public.rim_zladen_audit(conversation_id,actor_id,action,target_user_id,details) values(new.conversation_id,new.sender_id,'mute',v_target,jsonb_build_object('minutes',v_minutes,'reason',left(v_reason,500)));
      end if;
    elsif v_command='/unmute' then
      delete from public.rim_zladen_mutes where conversation_id=new.conversation_id and user_id=v_target;
      v_reply := 'Ограничение снято (если оно было активно).';
      insert into public.rim_zladen_audit(conversation_id,actor_id,action,target_user_id) values(new.conversation_id,new.sender_id,'unmute',v_target);
    elsif v_command='/kick' then
      delete from public.conversation_members where conversation_id=new.conversation_id and user_id=v_target;
      v_reply := 'Участник исключён из группы.';
      insert into public.rim_zladen_audit(conversation_id,actor_id,action,target_user_id) values(new.conversation_id,new.sender_id,'kick',v_target);
    elsif v_command='/ban' then
      v_reason := coalesce(nullif(btrim(regexp_replace(v_rest,'^[^ ]+[ ]*','')),''),'Причина не указана');
      insert into public.rim_zladen_bans(conversation_id,user_id,banned_by,reason) values(new.conversation_id,v_target,new.sender_id,left(v_reason,500))
      on conflict(conversation_id,user_id) do update set banned_by=excluded.banned_by,reason=excluded.reason,created_at=now();
      delete from public.conversation_members where conversation_id=new.conversation_id and user_id=v_target;
      v_reply := 'Участник заблокирован в группе и исключён.';
      insert into public.rim_zladen_audit(conversation_id,actor_id,action,target_user_id,details) values(new.conversation_id,new.sender_id,'ban',v_target,jsonb_build_object('reason',left(v_reason,500)));
    elsif v_command='/unban' then
      delete from public.rim_zladen_bans where conversation_id=new.conversation_id and user_id=v_target;
      v_reply := 'Блокировка в группе снята. Для возвращения участника добавьте его снова.';
      insert into public.rim_zladen_audit(conversation_id,actor_id,action,target_user_id) values(new.conversation_id,new.sender_id,'unban',v_target);
    end if;
  elsif v_group.type='group' and v_command='/command' then
    if not v_actor_manager then v_reply := 'Команда доступна только администраторам.';
    else
      v_username := lower(split_part(v_rest,' ',1));
      v_custom := btrim(substr(v_rest,length(v_username)+2));
      if v_username !~ '^[a-z0-9_]{2,24}$' or v_custom='' or length(v_custom)>1500 then v_reply := 'Формат: /command имя текст ответа.';
      else
        insert into public.rim_zladen_custom_commands(conversation_id,command,response,created_by)
        values(new.conversation_id,v_username,v_custom,new.sender_id)
        on conflict(conversation_id,command) do update set response=excluded.response,created_by=excluded.created_by,updated_at=now();
        v_reply := 'Команда /'||v_username||' сохранена.';
      end if;
    end if;
  elsif v_group.type='group' and v_command='/delcommand' then
    if not v_actor_manager then v_reply := 'Команда доступна только администраторам.';
    else
      v_username := lower(split_part(v_rest,' ',1));
      delete from public.rim_zladen_custom_commands where conversation_id=new.conversation_id and command=v_username;
      v_reply := 'Команда удалена (если существовала).';
    end if;
  elsif v_group.type='group' and v_command ~ '^/[a-z0-9_]{2,24}$' then
    select response into v_custom from public.rim_zladen_custom_commands
      where conversation_id=new.conversation_id and command=substr(v_command,2);
    v_reply := v_custom;
  end if;

  if v_reply is not null and length(v_reply)>0 then
    insert into public.chat_messages(conversation_id,sender_id,body,client_message_id,reply_to_message_id)
    values(new.conversation_id,v_bot.bot_user_id,left(v_reply,4000),'zladen-command:'||new.id::text,new.id)
    on conflict(sender_id,client_message_id) do nothing;
    update public.conversations set last_message_at=now() where id=new.conversation_id;
  end if;
  return new;
end $$;

create or replace function private.rim_zladen_handle_extended_message()
returns trigger language plpgsql security definer set search_path=pg_catalog,public,private as $$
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
begin
  -- Do not query bot registry, group membership and settings for normal chat messages.
  if new.sender_id is null or coalesce(new.body,'')='' then return new; end if;
  if left(ltrim(new.body),1) not in ('/','!','.')
     and lower(btrim(new.body)) not in ('кто я','мой баланс','моя репутация','мой профиль','помощь','злыдя')
     and lower(btrim(new.body)) !~ '^(кто ты|мой профиль|моя анкета)([[:space:]]|$)' then
    return new;
  end if;
  select * into v_bot from public.rim_system_bot_registry where bot_key='zladen' and is_active=true;
  if not found or v_bot.bot_user_id is null or new.sender_id=v_bot.bot_user_id then return new; end if;
  if not exists(select 1 from public.conversation_members where conversation_id=new.conversation_id and user_id=v_bot.bot_user_id) then return new; end if;
  select * into v_group from public.conversations where id=new.conversation_id;
  if not found or coalesce(v_group.e2e_mode,'off')='required' then return new; end if;
  if exists(select 1 from public.rim_system_bot_installs where user_id=new.sender_id and bot_key='zladen' and state in ('blocked','unsubscribed')) then return new; end if;

  v_token:=lower(split_part(btrim(new.body),' ',1));
  if v_token ~ '^[/!.]' then v_command:=regexp_replace(v_token,'^[/!.]',''); else v_command:=v_token; end if;
  v_command:=regexp_replace(v_command,'@'||coalesce(v_bot.username,'zladen_bot')||'$','');
  v_rest:=btrim(substr(btrim(new.body),length(split_part(btrim(new.body),' ',1))+1));
  if lower(btrim(new.body))='кто я' then v_command:='me'; v_rest:=''; end if;
  if lower(btrim(new.body)) like 'кто ты %' then v_command:='who'; v_rest:=btrim(substr(btrim(new.body),length('кто ты ')+1)); end if;
  if lower(btrim(new.body))='мой баланс' then v_command:='balance'; v_rest:=''; end if;
  if lower(btrim(new.body))='моя репутация' then v_command:='rep'; v_rest:=''; end if;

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
    if v_target is null then v_reply:='Пользователь не найден. Формат: /who UUID или /who @username';
    else
      select profile_visibility,bio,public_tag,reputation into v_profile_visibility,v_content,v_title,v_balance
        from public.rim_zladen_user_profiles where user_id=v_target;
      if not found or (v_profile_visibility='private' and v_target<>new.sender_id) or (v_profile_visibility='members' and v_target<>new.sender_id and (v_group.type<>'group' or not exists(select 1 from public.conversation_members where conversation_id=new.conversation_id and user_id=new.sender_id) or not exists(select 1 from public.conversation_members where conversation_id=new.conversation_id and user_id=v_target))) then v_reply:='Профиль не найден или скрыт настройками приватности.';
      else
        v_reply:='Профиль участника'||E'\nID: '||v_target::text||E'\nОписание: '||coalesce(nullif(v_content,''),'не заполнено')||E'\nТег: '||coalesce(nullif(v_title,''),'нет')||E'\nРепутация: '||coalesce(v_balance,0)::text;
      end if;
    end if;
  elsif v_command='privacy' then
    if lower(v_rest) not in ('public','members','private') then v_reply:='Формат: /privacy public|members|private';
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
    elsif v_target is null or v_amount is null or v_amount<1 or v_amount>100000 then v_reply:='Формат: /grant UUID количество причина (1–100000).';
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
    if v_target is null or v_amount is null or v_amount<1 or v_amount>100000 then v_reply:='Формат: /pay UUID количество (1–100000).';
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
      v_reply:='Твоя репутация: '||coalesce(v_balance,0)::text||'. Чтобы отметить участника: /rep UUID';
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
    if array_length(v_parts,1) is null or array_length(v_parts,1)<2 then v_reply:='Формат: /note название | текст';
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
    if v_target is null or length(v_reason)<2 then v_reply:='Формат: /report UUID причина';
    elsif v_target=new.sender_id then v_reply:='Нельзя отправить жалобу на себя.';
    elsif not exists(select 1 from public.conversation_members where conversation_id=new.conversation_id and user_id=v_target) then v_reply:='Участник не найден в этой беседе.';
    else
      insert into public.rim_zladen_reports(conversation_id,reporter_id,target_user_id,reason) values(new.conversation_id,new.sender_id,v_target,left(v_reason,120));
      v_reply:='Жалоба зарегистрирована. Её рассмотрит администрация беседы.';
    end if;
  elsif v_command='antispam' and v_group.type='group' then
    if v_rank<4 then v_reply:='Настраивать антиспам могут администраторы беседы.';
    elsif lower(v_rest) not in ('on','off') then v_reply:='Формат: /antispam on или /antispam off';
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
    elsif v_target is null or v_option is null or v_option<1 or v_option>4 then v_reply:='Формат: /rank UUID уровень(1–4) название';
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
    elsif v_target is null or v_award='' or not exists(select 1 from public.rim_zladen_award_catalog where award_key=v_award and is_active) then v_reply:='Формат: /award UUID merit_1 причина. Доступны merit_1 … merit_8.';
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
    if v_message_id is null or not exists(select 1 from public.chat_messages where id=v_message_id and conversation_id=new.conversation_id) then v_reply:='Формат: /bookmark UUID_сообщения [подпись]. Сообщение должно быть в этой беседе.';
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
    if v_message_id is null then v_reply:='Формат: /unbookmark UUID_сообщения';
    else delete from public.rim_zladen_bookmarks where owner_id=new.sender_id and message_id=v_message_id; v_reply:='Закладка удалена (если существовала).'; end if;
  elsif v_command='poll' and v_group.type='group' then
    v_parts:=string_to_array(v_rest,'|');
    if array_length(v_parts,1) is null or array_length(v_parts,1)<3 or array_length(v_parts,1)>11 then v_reply:='Формат: /poll вопрос | вариант 1 | вариант 2 [| ещё варианты]. Нужно 2–10 вариантов.';
    else
      v_title:=left(btrim(v_parts[1]),500);
      if v_title='' or exists(select 1 from unnest(v_parts[2:array_length(v_parts,1)]) x where btrim(x)='') then v_reply:='Вопрос и варианты не должны быть пустыми.';
      else
        insert into public.rim_zladen_polls(conversation_id,creator_id,question,options) values(new.conversation_id,new.sender_id,v_title,to_jsonb(v_parts[2:array_length(v_parts,1)])) returning id into v_poll_id;
        v_reply:='Голосование создано. ID: '||v_poll_id::text||E'\nГолосуй: /vote '||v_poll_id::text||' номер_варианта';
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
      v_reply:='Твой голос учтён. Его можно изменить повторной командой /vote.';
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
    v_reply:='Планировщик напоминаний подготовлен в базе, но фоновый исполнитель ещё не развёрнут. Напоминание пока не создано.';
  end if;

  if v_reply is not null and length(v_reply)>0 then
    insert into public.chat_messages(conversation_id,sender_id,body,client_message_id,reply_to_message_id)
    values(new.conversation_id,v_bot.bot_user_id,left(v_reply,4000),'zladen-ext:'||new.id::text,new.id)
    on conflict(sender_id,client_message_id) do nothing;
    update public.conversations set last_message_at=now() where id=new.conversation_id;
  end if;
  return new;
end $$;

create index if not exists rim_zladen_warnings_active_lookup_idx
  on public.rim_zladen_warnings(conversation_id,user_id) where active;
create index if not exists rim_zladen_mutes_active_lookup_idx
  on public.rim_zladen_mutes(conversation_id,user_id,expires_at);
create index if not exists rim_zladen_bans_lookup_idx
  on public.rim_zladen_bans(conversation_id,user_id);
create index if not exists rim_zladen_installs_state_lookup_idx
  on public.rim_system_bot_installs(user_id,bot_key,state);
create index if not exists rim_zladen_triggers_enabled_lookup_idx
  on public.rim_zladen_triggers(conversation_id,enabled,priority);

comment on function private.rim_zladen_handle_message() is
  'Zladen moderation dispatcher with a non-command fast path, Russian natural-language aliases and reply threading.';
comment on function private.rim_zladen_handle_extended_message() is
  'Zladen platform dispatcher with a non-command fast path and reply threading.';
