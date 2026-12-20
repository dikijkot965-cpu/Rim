-- Zlydya reply ordering and explicit Russian instruction command.
-- Additive runtime-only change: no schema/table changes and no E2E scope expansion.

-- Ensure every generated command reply is chronologically after its source message.
-- The message renderer orders by created_at; reply_to_message_id alone does not
-- guarantee visual order when timestamps are equal at database precision.
create or replace function private.rim_zladen_attach_reply_parent()
returns trigger language plpgsql security definer
set search_path=pg_catalog,public,private as $function$
declare
  v_bot_id uuid;
  v_source_text text;
  v_source_id uuid;
  v_source_created_at timestamptz;
begin
  if new.sender_id is null or new.reply_to_message_id is not null
     or coalesce(new.client_message_id,'') !~ '^zladen-(command|ext|game-economy|social|filter|clan|command-controls|menu|help-detail|trigger|command-denied|antispam|arcade):'
  then return new; end if;

  select bot_user_id into v_bot_id
  from public.rim_system_bot_registry
  where bot_key='zladen' and is_active=true
  limit 1;

  if v_bot_id is null or new.sender_id<>v_bot_id then return new; end if;

  v_source_text:=substring(new.client_message_id from '([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})$');
  if v_source_text is null then return new; end if;
  begin
    v_source_id:=v_source_text::uuid;
  exception when others then
    return new;
  end;

  select created_at into v_source_created_at
  from public.chat_messages
  where id=v_source_id and conversation_id=new.conversation_id;

  if found then
    new.reply_to_message_id:=v_source_id;
    new.created_at:=greatest(coalesce(new.created_at,clock_timestamp()),v_source_created_at+interval '1 millisecond');
  end if;
  return new;
end;
$function$;

-- Reserve one exact phrase for a full command manual. It deliberately normalizes
-- to an otherwise unused command so ordinary dispatchers do not emit a second menu.
do $normalizer$
declare
  v_definition text;
  v_original text;
begin
  select pg_get_functiondef(p.oid) into v_definition
  from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where n.nspname='private' and p.proname='rim_zladen_command_token'
  limit 1;

  if v_definition is null then
    raise exception 'rim_zladen_command_token is missing';
  end if;

  v_original:=v_definition;
  if position('злыдя инструкция' in lower(v_definition))=0 then
    v_definition:=replace(
      v_definition,
      E'begin\n  v_match:=regexp_match',
      E'begin\n  if lower(btrim(coalesce(p_body,'''')))=''злыдя инструкция'' then return ''/instruction''; end if;\n  v_match:=regexp_match'
    );
  end if;

  if v_definition=v_original and position('злыдя инструкция' in lower(v_definition))=0 then
    raise exception 'Could not add Злыдя инструкция command alias';
  end if;
  execute v_definition;
end;
$normalizer$;

create or replace function private.rim_zladen_instruction_reply()
returns trigger language plpgsql security definer
set search_path=pg_catalog,public,private as $function$
declare
  v_bot_id uuid;
  v_type text;
  v_e2e_mode text;
  v_is_secret boolean;
  v_reply text;
begin
  if new.sender_id is null or lower(btrim(coalesce(new.body,'')))<>'злыдя инструкция' then
    return new;
  end if;

  select bot_user_id into v_bot_id
  from public.rim_system_bot_registry
  where bot_key='zladen' and is_active=true
  limit 1;
  if v_bot_id is null or new.sender_id=v_bot_id then return new; end if;

  select type,e2e_mode,is_secret into v_type,v_e2e_mode,v_is_secret
  from public.conversations where id=new.conversation_id;
  if not found or v_type not in ('direct','group') or coalesce(v_is_secret,false)
     or coalesce(v_e2e_mode,'off') in ('pending','required') then
    return new;
  end if;

  if not exists (
    select 1 from public.conversation_members
    where conversation_id=new.conversation_id and user_id=v_bot_id
  ) then return new; end if;

  if exists (
    select 1 from public.rim_system_bot_installs
    where user_id=new.sender_id and bot_key='zladen'
      and state in ('blocked','unsubscribed')
  ) then return new; end if;

  v_reply :=
'ЗЛЫДЯ — ИНСТРУКЦИЯ ПО КОМАНДАМ

КАК ПОЛЬЗОВАТЬСЯ
Пиши команду отдельным сообщением. Русские команды можно писать без / и без регистра. Старые slash-команды тоже поддерживаются. В группах команды модерации доступны только участникам с нужными правами. Для подробной справки по одной команде используй /help ban (вместо ban укажи нужную команду).

БЫСТРЫЙ СТАРТ
меню — список команд; правила — правила группы; админы — администрация; инфо — сведения о группе; статистика — статистика; пинг — проверка ответа; ид — идентификаторы.

МОДЕРАЦИЯ
Бан @username причина; Разбан @username; Мут @username 15 причина; Размут @username; Кик @username; Варн @username причина; предупреждения @username; снятьпредупреждения @username.
Время мута указывается в минутах (от 1 до 10080). Указывай @username участника, а не отображаемое имя.

ПРАВИЛА И ЗАЩИТА ГРУППЫ
установитьправила текст; приветствие текст; антиспам вкл или антиспам выкл.
Фильтры: фильтр ссылки вкл|выкл; фильтр слово добавить ФРАЗА; фильтр слово удалить ФРАЗА; фильтр слова; фильтр статус.
Автоматические ответы: триггер добавить имя | содержит:фраза | ответ:текст; триггер список; триггер удалить имя.

КОМАНДЫ И ПРАВА
команда имя текст ответа; удалитькоманду имя.
псевдоним добавить короткое_имя команда; псевдоним удалить короткое_имя; псевдонимы список.
правакоманд список; правакоманд установить команда уровень; правакоманд выключить команда; правакоманд включить команда.

ПРОФИЛЬ И СООБЩЕСТВО
профиль; кто @username; описание текст; тег метка; приватность публичный|участники|приватный.
репутация @username; награды; должность @username уровень название.
заметка название | текст; заметки; закладка UUID_сообщения [подпись]; закладки; убратьзакладку UUID_сообщения.
жалоба @username причина; жалобы — очередь для модераторов.

ОПРОСЫ И НАПОМИНАНИЯ
опрос вопрос | вариант 1 | вариант 2 [| вариант 3…]; голос номер; результаты; закрытьопрос.
напоминание 10м текст; напоминание 2ч текст; напоминание 1д ежедневно текст; напоминание список; напоминание отменить ID.

ИГРЫ
кубик [число граней]; рандом [от] [до]; выбери вариант 1 | вариант 2; даилинет вопрос; процент текст; кто; пара; игры; викторина; ответ номер.
Это развлекательные команды, а не прогнозы или советы для важных решений.

ВНУТРЕННЯЯ ЭКОНОМИКА
баланс; ежедневная; перевод @username количество; магазин; купить ключ [количество]; инвентарь; рынок; продать ключ количество цена_за_штуку; купитьлот ID_объявления количество; отменитьлот ID.
Жетоны и предметы существуют только внутри RIM и не являются реальными деньгами.

КЛАНЫ
клан создать slug | название | описание; клан вступить slug_или_код; клан информация; клан выйти; клан доступ публичный|закрытый.
Команды управления кланом зависят от роли и прав участника.

ВАЖНЫЕ ОГРАНИЧЕНИЯ
Злыдя обрабатывает команды и настроенные автоматизации, а не является универсальной нейросетью для свободного диалога. Системные обработчики не читают и не отвечают в секретных и E2E-required беседах. Не выдавай боту права администратора автоматически: назначай только необходимые права вручную.
Если команда не срабатывает, проверь написание, права, подключение Злыди к группе и то, что беседа не является секретной/E2E.';

  insert into public.chat_messages(
    conversation_id,sender_id,body,client_message_id,reply_to_message_id,created_at
  ) values (
    new.conversation_id,
    v_bot_id,
    left(v_reply,4000),
    'zladen-instruction:'||new.id::text,
    new.id,
    greatest(clock_timestamp(),new.created_at+interval '1 millisecond')
  )
  on conflict(sender_id,client_message_id) do nothing;

  return new;
end;
$function$;

revoke all on function private.rim_zladen_instruction_reply() from public,anon,authenticated;
drop trigger if exists z_rim_zladen_instruction_reply on public.chat_messages;
create trigger z_rim_zladen_instruction_reply
after insert on public.chat_messages
for each row execute function private.rim_zladen_instruction_reply();

comment on function private.rim_zladen_instruction_reply() is
'Returns a Russian command manual for the exact phrase Злыдя инструкция in non-E2E chats; bot response is explicitly threaded under the user message.';
