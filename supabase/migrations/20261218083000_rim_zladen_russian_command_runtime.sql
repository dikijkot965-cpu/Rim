-- Russian-first command runtime and reply threading for Zlydya.
-- Existing command handlers, moderation checks and E2E exclusions are preserved.

create or replace function private.rim_zladen_command_token(p_body text)
returns text language plpgsql immutable set search_path=pg_catalog as $function$
declare v_match text[]; v_token text;
begin
  v_match:=regexp_match(btrim(coalesce(p_body,'')),'^([^[:space:]]+)');
  if v_match is null then return ''; end if;
  v_token:=lower(regexp_replace(v_match[1],'@[^[:space:]]+$',''));
  if v_token ~ '^[/!.]' then return v_token; end if;
  return case v_token
    when 'меню' then '/menu' when 'помощь' then '/menu' when 'помоги' then '/menu'
    when 'злыдя' then '/menu' when 'возможности' then '/menu' when 'команды' then '/commands'
    when 'статистика' then '/stats' when 'правила' then '/rules' when 'установитьправила' then '/setrules'
    when 'админы' then '/admins' when 'администраторы' then '/admins'
    when 'предупреждения' then '/warnings' when 'предупреждение' then '/warn' when 'варн' then '/warn'
    when 'предупреди' then '/warn' when 'снятьпредупреждения' then '/clearwarns'
    when 'бан' then '/ban' when 'разбан' then '/unban' when 'мут' then '/mute' when 'размут' then '/unmute' when 'кик' then '/kick'
    when 'баланс' then '/balance' when 'мой' then '/profile' when 'моя' then '/rep'
    when 'профиль' then '/profile' when 'анкета' then '/me' when 'кто' then '/who'
    when 'описание' then '/bio' when 'тег' then '/tag' when 'приватность' then '/privacy'
    when 'репутация' then '/rep' when 'награды' then '/awards' when 'выдатьнаграду' then '/award'
    when 'инфо' then '/info' when 'информация' then '/info' when 'пинг' then '/ping' when 'ид' then '/id' when 'айди' then '/id'
    when 'фильтр' then '/filter' when 'фильтры' then '/filter' when 'клан' then '/clan' when 'кланы' then '/clan'
    when 'триггер' then '/trigger' when 'антиспам' then '/antispam' when 'ранг' then '/rank' when 'должность' then '/rank'
    when 'жалоба' then '/report' when 'жалобы' then '/reports' when 'опрос' then '/poll' when 'голос' then '/vote'
    when 'результаты' then '/pollresults' when 'закрытьопрос' then '/pollclose'
    when 'ежедневно' then '/daily' when 'ежедневная' then '/daily' when 'магазин' then '/shop'
    when 'купить' then '/buy' when 'инвентарь' then '/inventory' when 'рынок' then '/market'
    when 'продать' then '/market_sell' when 'купитьлот' then '/market_buy' when 'отменитьлот' then '/market_cancel'
    when 'викторина' then '/quiz' when 'ответ' then '/answer' when 'топ' then '/top'
    when 'перевод' then '/pay' when 'начислить' then '/grant' when 'заметка' then '/note' when 'заметки' then '/notes'
    when 'закладка' then '/bookmark' when 'закладки' then '/bookmarks' when 'убратьзакладку' then '/unbookmark'
    when 'напоминание' then '/remind' when 'напомни' then '/remind' when 'псевдоним' then '/alias' when 'псевдонимы' then '/aliases'
    when 'команда' then '/command' when 'удалитькоманду' then '/delcommand'
    when 'кубик' then '/dice' when 'брось' then '/roll' when 'рандом' then '/random' when 'выбери' then '/choose'
    when 'даилинет' then '/yesno' when 'процент' then '/percent' when 'пара' then '/pair' when 'паравсем' then '/pair_all'
    when 'игры' then '/games' when 'игрыстатистика' then '/game_stats' when 'игрытоп' then '/game_top'
    when 'сказать' then '/say' when 'дайпять' then '/highfive' when 'пять' then '/highfive'
    when 'рукопожатие' then '/handshake' when 'поздравь' then '/congrats' when 'похвали' then '/praise'
    when 'извинись' then '/apologize' when 'обними' then '/hug' when 'погладь' then '/pat' when 'чай' then '/tea'
    when 'приветствие' then '/setwelcome'
    else v_token end;
end;
$function$;

create or replace function private.rim_zladen_is_command(p_body text)
returns boolean language sql immutable set search_path=pg_catalog,private as $function$
  select private.rim_zladen_command_token(p_body) ~ '^[/!.]';
$function$;

create or replace function private.rim_zladen_command_rest(p_body text)
returns text language plpgsql immutable set search_path=pg_catalog,private as $function$
declare v_match text[]; v_rest text; v_parts text[]; v_command text; v_sub text; v_tail text;
begin
  v_match:=regexp_match(btrim(coalesce(p_body,'')),'^[^[:space:]]+[[:space:]]+(.*)$');
  if v_match is null then return ''; end if;
  v_rest:=btrim(coalesce(v_match[1],''));
  v_parts:=regexp_match(v_rest,'^([^[:space:]]+)(?:[[:space:]]+(.*))?$');
  if v_parts is null then return v_rest; end if;
  v_command:=private.rim_zladen_command_token(p_body);
  v_sub:=lower(v_parts[1]); v_tail:=btrim(coalesce(v_parts[2],''));
  if v_command='/filter' then
    v_sub:=case v_sub when 'ссылки' then 'links' when 'слово' then 'word' when 'слова' then 'words' when 'статус' then 'status' else v_sub end;
    v_tail:=regexp_replace(v_tail,'^добавить([[:space:]]|$)','add\1');
    v_tail:=regexp_replace(v_tail,'^удалить([[:space:]]|$)','del\1');
    v_tail:=regexp_replace(v_tail,'^вкл([[:space:]]|$)','on\1');
    v_tail:=regexp_replace(v_tail,'^выкл([[:space:]]|$)','off\1');
    v_tail:=regexp_replace(v_tail,'^включить([[:space:]]|$)','on\1');
    v_tail:=regexp_replace(v_tail,'^выключить([[:space:]]|$)','off\1');
  elsif v_command='/clan' then
    v_sub:=case v_sub when 'создать' then 'create' when 'вступить' then 'join' when 'пригласить' then 'invite'
      when 'приглашение' then 'invite' when 'выйти' then 'leave' when 'информация' then 'info'
      when 'доступ' then 'visibility' when 'кик' then 'kick' when 'назначить' then 'promote'
      when 'удалить' then 'delete' else v_sub end;
    v_tail:=regexp_replace(v_tail,'^публичный([[:space:]]|$)','public\1');
    v_tail:=regexp_replace(v_tail,'^закрытый([[:space:]]|$)','private\1');
  elsif v_command='/trigger' then
    v_sub:=case v_sub when 'добавить' then 'add' when 'список' then 'list' when 'удалить' then 'del'
      when 'приветствие' then 'join_add' else v_sub end;
  elsif v_command='/antispam' then
    v_sub:=case v_sub when 'вкл' then 'on' when 'включить' then 'on' when 'выкл' then 'off' when 'выключить' then 'off' else v_sub end;
  elsif v_command='/privacy' then
    v_sub:=case v_sub when 'публичный' then 'public' when 'участники' then 'members'
      when 'личный' then 'private' when 'приватный' then 'private' else v_sub end;
  end if;
  return v_sub || case when v_tail<>'' then ' '||v_tail else '' end;
end;
$function$;

create or replace function private.rim_zladen_attach_reply_parent()
returns trigger language plpgsql security definer set search_path=pg_catalog,public,private as $function$
declare v_bot_id uuid; v_source_text text; v_source_id uuid;
begin
  if new.sender_id is null or new.reply_to_message_id is not null
     or coalesce(new.client_message_id,'') !~ '^zladen-(command|ext|game-economy|social|filter|clan|command-controls|menu|help-detail|trigger|command-denied|antispam|arcade):'
  then return new; end if;
  select bot_user_id into v_bot_id from public.rim_system_bot_registry
  where bot_key='zladen' and is_active=true limit 1;
  if v_bot_id is null or new.sender_id<>v_bot_id then return new; end if;
  v_source_text:=substring(new.client_message_id from '([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})$');
  if v_source_text is null then return new; end if;
  begin v_source_id:=v_source_text::uuid; exception when others then return new; end;
  if exists(select 1 from public.chat_messages where id=v_source_id and conversation_id=new.conversation_id) then
    new.reply_to_message_id:=v_source_id;
  end if;
  return new;
end;
$function$;

do $migration$
declare r record; v_definition text; v_position integer; v_fast_path_count integer:=0;
begin
  for r in
    select p.oid,p.proname from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='private' and p.proname in (
      'rim_zladen_before_message_controls','rim_zladen_filter_commands','rim_zladen_handle_clan_commands',
      'rim_zladen_handle_command_controls','rim_zladen_handle_extended_message','rim_zladen_handle_games_economy_triggers',
      'rim_zladen_handle_menu_message','rim_zladen_handle_message','rim_zladen_handle_social_games','rim_zladen_help_detail'
    ) and p.prorettype='pg_catalog.trigger'::regtype
    order by p.proname
  loop
    v_definition:=pg_get_functiondef(r.oid);
    if r.proname<>'rim_zladen_before_message_controls' then
      v_position:=strpos(v_definition,E'\nbegin');
      if v_position=0 then raise exception 'Cannot locate BEGIN in %',r.proname; end if;
      v_definition:=overlay(v_definition placing E'\nbegin\n  if not private.rim_zladen_is_command(new.body) then return new; end if;'
        from v_position for length(E'\nbegin'));
      v_fast_path_count:=v_fast_path_count+1;
    end if;
    v_definition:=replace(v_definition,'v_token:=lower(split_part(btrim(new.body),'' '',1));','v_token:=private.rim_zladen_command_token(new.body);');
    v_definition:=replace(v_definition,'v_token := lower(split_part(btrim(new.body), '' '', 1));','v_token := private.rim_zladen_command_token(new.body);');
    v_definition:=replace(v_definition,'v_token := regexp_replace(lower(split_part(btrim(new.body), '' '', 1)), ''@[^ ]+$'', '''');','v_token := private.rim_zladen_command_token(new.body);');
    if r.proname='rim_zladen_handle_message' then
      v_definition:=replace(v_definition,'v_command:=regexp_replace(lower(split_part(btrim(new.body),'' '',1)),''@zladen_bot$'','''');','v_command:=private.rim_zladen_command_token(new.body);');
    end if;
    v_definition:=replace(v_definition,'v_rest:=btrim(substr(btrim(new.body),length(split_part(btrim(new.body),'' '',1))+1));','v_rest:=private.rim_zladen_command_rest(new.body);');
    v_definition:=replace(v_definition,'v_rest := btrim(substr(btrim(new.body), length(split_part(btrim(new.body), '' '', 1)) + 1));','v_rest := private.rim_zladen_command_rest(new.body);');
    if r.proname='rim_zladen_handle_extended_message' then
      v_definition:=replace(v_definition,
        'if lower(btrim(new.body))=''моя репутация'' then v_command:=''rep''; v_rest:=''''; end if;',
        'if lower(btrim(new.body))=''моя репутация'' then v_command:=''rep''; v_rest:=''''; end if; if lower(btrim(new.body))=''мой профиль'' then v_command:=''profile''; v_rest:=''''; end if;');
    end if;
    execute v_definition;
  end loop;
  if v_fast_path_count<>9 then raise exception 'Expected 9 fast paths, applied %',v_fast_path_count; end if;
end;
$migration$;

do $menu$
declare v_definition text;
begin
  select pg_get_functiondef(p.oid) into v_definition
  from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where n.nspname='private' and p.proname='rim_zladen_handle_menu_message' limit 1;
  v_definition:=replace(v_definition,'/me — моя анкета','профиль — моя анкета');
  v_definition:=replace(v_definition,'/who UUID или @username — анкета пользователя','кто UUID или @username — анкета пользователя');
  v_definition:=replace(v_definition,'/bio текст — описание','описание текст — описание');
  v_definition:=replace(v_definition,'/tag текст — тег','тег текст — тег');
  v_definition:=replace(v_definition,'/privacy public|members|private — приватность','приватность публичный|участники|приватный');
  v_definition:=replace(v_definition,'/balance — баланс жетонов','баланс — баланс жетонов');
  v_definition:=replace(v_definition,'/note название | текст — заметка','заметка название | текст — заметка');
  v_definition:=replace(v_definition,'/notes — мои заметки','заметки — мои заметки');
  v_definition:=replace(v_definition,'/bookmark UUID — закладка','закладка UUID — закладка');
  v_definition:=replace(v_definition,'/bookmarks — список закладок','закладки — список закладок');
  v_definition:=replace(v_definition,'/ping — проверка связи','пинг — проверка связи');
  v_definition:=replace(v_definition,'/id — идентификаторы переписки и аккаунта','ид — идентификаторы переписки и аккаунта');
  v_definition:=replace(v_definition,'/rep [UUID] — репутация','репутация [UUID] — репутация');
  v_definition:=replace(v_definition,'/awards — награды','награды — награды');
  v_definition:=replace(v_definition,'/info — информация о группе','инфо — информация о группе');
  v_definition:=replace(v_definition,'/rules — правила','правила — правила');
  v_definition:=replace(v_definition,'/admins — администрация','админы — администрация');
  v_definition:=replace(v_definition,'/stats — статистика модерации','статистика — статистика модерации');
  v_definition:=replace(v_definition,'/top — рейтинг активности','топ — рейтинг активности');
  v_definition:=replace(v_definition,'/report UUID причина — жалоба','жалоба @username причина — жалоба');
  v_definition:=replace(v_definition,'/poll вопрос | вариант 1 | вариант 2 — голосование','опрос вопрос | вариант 1 | вариант 2 — голосование');
  v_definition:=replace(v_definition,'/vote ID номер — голос','голос ID номер — голос');
  v_definition:=replace(v_definition,'/pollresults ID — результаты','результаты ID — результаты');
  v_definition:=replace(v_definition,'/pay UUID количество — перевод','перевод @username количество — перевод');
  v_definition:=replace(v_definition,'/warn UUID причина','варн @username причина');
  v_definition:=replace(v_definition,'/warnings [UUID]','предупреждения [@username]');
  v_definition:=replace(v_definition,'/clearwarns UUID','снятьпредупреждения @username');
  v_definition:=replace(v_definition,'/mute UUID минуты причина','мут @username минуты причина');
  v_definition:=replace(v_definition,'/unmute UUID','размут @username');
  v_definition:=replace(v_definition,'/kick UUID','кик @username');
  v_definition:=replace(v_definition,'/ban UUID причина','бан @username причина');
  v_definition:=replace(v_definition,'/unban UUID','разбан @username');
  v_definition:=replace(v_definition,'/rank UUID 1–4 название','должность @username 1–4 название');
  v_definition:=replace(v_definition,'/award UUID merit_1…merit_8 причина','выдатьнаграду @username merit_1…merit_8 причина');
  v_definition:=replace(v_definition,'/grant UUID количество причина','начислить @username количество причина');
  v_definition:=replace(v_definition,'/antispam on|off','антиспам вкл|выкл');
  v_definition:=replace(v_definition,'/setrules текст','установитьправила текст');
  v_definition:=replace(v_definition,'/setwelcome текст','приветствие текст');
  v_definition:=replace(v_definition,'/command имя ответ','команда имя ответ');
  v_definition:=replace(v_definition,'/delcommand имя','удалитькоманду имя');
  execute v_definition;
end;
$menu$;

drop trigger if exists rim_zladen_attach_reply_parent on public.chat_messages;
create trigger rim_zladen_attach_reply_parent before insert on public.chat_messages
for each row execute function private.rim_zladen_attach_reply_parent();

revoke all on function private.rim_zladen_command_token(text) from public,anon,authenticated;
revoke all on function private.rim_zladen_is_command(text) from public,anon,authenticated;
revoke all on function private.rim_zladen_command_rest(text) from public,anon,authenticated;
revoke all on function private.rim_zladen_attach_reply_parent() from public,anon,authenticated;
comment on function private.rim_zladen_command_token(text) is 'Russian-first canonical command token normalization for Zlydya.';
comment on function private.rim_zladen_command_rest(text) is 'Whitespace-safe command argument parser with Russian subcommand aliases.';
comment on function private.rim_zladen_attach_reply_parent() is 'Automatically links Zlydya bot replies to their originating chat message.';
