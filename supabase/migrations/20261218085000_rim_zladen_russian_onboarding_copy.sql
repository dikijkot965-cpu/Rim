-- Finish Russian-first copy across onboarding, help, moderation and utility handlers.
do $aliases$
declare v_definition text;
begin
  select pg_get_functiondef(p.oid) into v_definition
  from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where n.nspname='private' and p.proname='rim_zladen_command_token' limit 1;
  v_definition:=replace(v_definition,$old$when 'команды' then '/commands'$old$,$new$when 'команды' then '/menu'$new$);
  v_definition:=replace(v_definition,$old$when 'псевдонимы' then '/aliases'$old$,$new$when 'псевдонимы' then '/alias' when 'правакоманд' then '/cmdperm'$new$);
  execute v_definition;

  select pg_get_functiondef(p.oid) into v_definition
  from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where n.nspname='private' and p.proname='rim_zladen_command_rest' limit 1;
  v_definition:=replace(v_definition,
    $old$  elsif v_command='/remind' then
    v_sub:=case v_sub when 'список' then 'list' when 'отменить' then 'cancel' else v_sub end;
    v_tail:=regexp_replace(v_tail,'^ежедневно([[:space:]]|$)','daily\\1');
  elsif v_command='/antispam' then$old$,
    $new$  elsif v_command='/alias' then
    v_sub:=case v_sub when 'добавить' then 'add' when 'удалить' then 'del' when 'список' then 'list' else v_sub end;
  elsif v_command='/cmdperm' then
    v_sub:=case v_sub when 'список' then 'list' when 'установить' then 'set'
      when 'выключить' then 'off' when 'включить' then 'on' else v_sub end;
  elsif v_command='/antispam' then$new$);
  execute v_definition;
end;
$aliases$;

do $copy$
declare r record; v_definition text; v_original text;
begin
  for r in
    select p.oid,p.proname from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where (n.nspname='private' and p.proname in (
      'rim_zladen_group_bot_arrival','rim_zladen_handle_menu_message','rim_zladen_filter_commands',
      'rim_zladen_handle_clan_commands','rim_zladen_handle_command_controls','rim_zladen_handle_extended_message',
      'rim_zladen_handle_games_economy_triggers','rim_zladen_handle_message','rim_zladen_handle_social_games'
    )) or (n.nspname='public' and p.proname='rim_zladen_install_for_user')
    order by p.proname
  loop
    v_definition:=pg_get_functiondef(r.oid);
    v_original:=v_definition;

    -- Group arrival and private-install welcome copy.
    v_definition:=replace(v_definition,
      'Для начала напиши /menu — покажу доступные команды.',
      'Для начала напиши «меню» — покажу доступные команды.');
    v_definition:=replace(v_definition,
      'Правила: /rules  •  Администрация: /admins  •  Информация: /info',
      'Правила: «правила»  •  Администрация: «админы»  •  Информация: «инфо»');
    v_definition:=replace(v_definition,
      'Администраторы могут настроить приветствие командой /setwelcome и правила командой /setrules.',
      'Администраторы могут настроить приветствие командой «приветствие» и правила командой «установитьправила».');
    v_definition:=replace(v_definition,
      'Привет! Я Злыдень — системный помощник РИМа. Пока мои команды находятся в разработке. Напиши /help, чтобы увидеть доступные команды.',
      'Привет! Я Злыдя — системный помощник RIM. Напиши «меню», чтобы увидеть команды. В группах меня можно подключить через настройки группы.');

    -- Main help replies and moderation usage.
    v_definition:=replace(v_definition,
      $old$v_reply:='Злыдя — помощник группы.'||E'\n'||'/rules — правила; /info — информация; /admins — администраторы; /stats — статистика.'||E'\n'||'Администраторам: /setrules текст, /setwelcome текст, /warn UUID причина, /warnings [UUID], /clearwarns UUID, /mute UUID минуты причина, /unmute UUID, /kick UUID, /ban UUID причина, /unban UUID, /command имя ответ, /delcommand имя.';$old$,
      $new$v_reply:='Злыдя — помощник группы.'||E'\n'||'правила — правила; инфо — информация; админы — администраторы; статистика — сводка.'||E'\n'||'Администраторам: установитьправила текст, приветствие текст, варн @username причина, предупреждения [@username], снятьпредупреждения @username, мут @username минуты причина, размут @username, кик @username, бан @username причина, разбан @username, команда имя ответ, удалитькоманду имя.';$new$);
    v_definition:=replace(v_definition,
      $old$else v_reply:='Я Злыдя — системный помощник РИМа.'||E'\n'||'/start, /help, /commands, /ping, /id, /info.'; end if;$old$,
      $new$else v_reply:='Я Злыдя — системный помощник RIM.'||E'\n'||'Напиши «меню» для списка команд. Также доступны: пинг, ид, инфо.'; end if;$new$);
    v_definition:=replace(v_definition,'Формат: /mute UUID минуты причина (1–10080).','Формат: мут @username минуты причина (1–10080).');
    v_definition:=replace(v_definition,'Нужен корректный UUID участника. Используй /id для своего ID.','Укажи корректный ID участника. Свой ID можно получить командой «ид».');
    v_definition:=replace(v_definition,'Формат: /command имя текст ответа.','Формат: команда имя текст ответа.');
    v_definition:=replace(v_definition,'v_reply:=''Команда /''||v_username||'' сохранена.'';','v_reply:=''Команда «''||v_username||''» сохранена.'';');

    -- Menu and moderation filters.
    v_definition:=replace(v_definition,'/who UUID или @username — анкета участника','кто UUID или @username — анкета участника');
    v_definition:=replace(v_definition,'/notes — заметки','заметки — заметки');
    v_definition:=replace(v_definition,'/bookmark UUID — сохранить сообщение','закладка UUID — сохранить сообщение');
    v_definition:=replace(v_definition,'/bookmarks — закладки','закладки — закладки');
    v_definition:=replace(v_definition,
      'Фильтры Злыди: /filter links on|off · /filter word add ФРАЗА · /filter word del ФРАЗА · /filter words · /filter status',
      'Фильтры Злыди: фильтр ссылки вкл|выкл · фильтр слово добавить ФРАЗА · фильтр слово удалить ФРАЗА · фильтр слова · фильтр статус');

    -- Clan commands.
    v_definition:=replace(v_definition,'Формат: /clan join slug или /clan join CODE.','Формат: клан вступить slug или клан вступить CODE.');
    v_definition:=replace(v_definition,'Формат: /clan create slug | название | описание.','Формат: клан создать slug | название | описание.');
    v_definition:=replace(v_definition,'Неизвестная команда. Напиши /clan help.','Неизвестная команда. Напиши «меню» для списка команд.');
    v_definition:=replace(v_definition,'Формат: /clan kick UUID. Нельзя исключить владельца.','Формат: клан кик UUID. Нельзя исключить владельца.');
    v_definition:=replace(v_definition,'Формат: /clan visibility public|private. Команда доступна владельцу.','Формат: клан доступ публичный|закрытый. Команда доступна владельцу.');

    -- Alias and command-permission management.
    v_definition:=replace(v_definition,$old$Для /'||v_target||' установлен минимальный уровень $old$,$new$Для выбранной команды установлен минимальный уровень $new$);
    v_definition:=replace(v_definition,$old$Псевдоним /'||lower(v_args[2])||' теперь вызывает /'||lower(v_args[3])||'.$old$,$new$Псевдоним «'||lower(v_args[2])||'» теперь вызывает «'||lower(v_args[3])||'». $new$);
    v_definition:=replace(v_definition,'Формат: /alias add псевдоним команда или /alias del псевдоним.','Формат: псевдоним добавить имя команда или псевдоним удалить имя.');
    v_definition:=replace(v_definition,$old$Команда /'||v_target||' теперь $old$,$new$Команда «'||v_target||'» теперь $new$);
    v_definition:=replace(v_definition,'Формат: /cmdperm list, /cmdperm set команда уровень, /cmdperm off команда, /cmdperm on команда.','Формат: правакоманд список; правакоманд установить команда уровень; правакоманд выключить команда; правакоманд включить команда.');

    -- Extended profile, moderation, reminders, polls and economy help.
    v_definition:=replace(v_definition,'Чтобы отметить участника: /rep UUID','Чтобы отметить участника: репутация @username');
    v_definition:=replace(v_definition,'Формат: /note название | текст','Формат: заметка название | текст');
    v_definition:=replace(v_definition,'Формат: /report UUID причина','Формат: жалоба @username причина');
    v_definition:=replace(v_definition,'Формат: /antispam on или /antispam off','Формат: антиспам вкл или антиспам выкл');
    v_definition:=replace(v_definition,'Формат: /award UUID merit_1 причина. Доступны merit_1 … merit_8.','Формат: выдатьнаграду @username merit_1 причина. Доступны merit_1 … merit_8.');
    v_definition:=replace(v_definition,'Формат: /bookmark UUID_сообщения [подпись]. Сообщение должно быть в этой беседе.','Формат: закладка UUID_сообщения [подпись]. Сообщение должно быть в этой беседе.');
    v_definition:=replace(v_definition,'Формат: /unbookmark UUID_сообщения','Формат: убратьзакладку UUID_сообщения');
    v_definition:=replace(v_definition,'Формат: /poll вопрос | вариант 1 | вариант 2 [| ещё варианты]. Нужно 2–10 вариантов.','Формат: опрос вопрос | вариант 1 | вариант 2 [| ещё варианты]. Нужно 2–10 вариантов.');
    v_definition:=replace(v_definition,'Голосуй: /vote ','Голосуй: голос ');
    v_definition:=replace(v_definition,'Его можно изменить повторной командой /vote.','Его можно изменить повторной командой «голос».');
    v_definition:=replace(v_definition,'Отмена: /remind cancel ID.','Отмена: напоминание отменить ID.');
    v_definition:=replace(v_definition,'Укажи ID напоминания из /remind list.','Укажи ID напоминания из команды «напоминание список».');
    v_definition:=replace(v_definition,'Формат: /remind 10m текст, /remind 2h текст, /remind 1d daily текст. Просмотр: /remind list.','Формат: напоминание 10м текст, напоминание 2ч текст, напоминание 1д ежедневно текст. Просмотр: напоминание список.');
    v_definition:=replace(v_definition,'Формат: /rank UUID уровень(1–4) название','Формат: должность @username уровень(1–4) название');
    v_definition:=replace(v_definition,'Пользователь не найден. Формат: /who UUID или /who @username','Пользователь не найден. Формат: кто UUID или @username');
    v_definition:=replace(v_definition,'Формат: /privacy public|members|private','Формат: приватность публичный|участники|приватный');
    v_definition:=replace(v_definition,'Формат: /grant UUID количество причина (1–100000).','Формат: начислить @username количество причина (1–100000).');
    v_definition:=replace(v_definition,'Формат: /pay UUID количество (1–100000).','Формат: перевод @username количество (1–100000).');

    -- Games, market and trigger help.
    v_definition:=replace(v_definition,'Добавить: /trigger add название | contains:текст | reply:ответ','Добавить: триггер добавить название | содержит:текст | ответ:текст');
    v_definition:=replace(v_definition,'Ответ: /answer номер.','Ответ: ответ номер.');
    v_definition:=replace(v_definition,'Сначала получи вопрос командой /quiz.','Сначала получи вопрос командой «викторина».');
    v_definition:=replace(v_definition,'Покупка: /buy ключ [количество].','Покупка: купить ключ [количество].');
    v_definition:=replace(v_definition,'Список предметов: /shop.','Список предметов: магазин.');
    v_definition:=replace(v_definition,'Посмотри баланс: /balance.','Посмотри баланс: баланс.');
    v_definition:=replace(v_definition,'Загляни в /shop.','Загляни в «магазин».');
    v_definition:=replace(v_definition,'Купить: /market_buy ID_объявления количество.','Купить: купилот ID_объявления количество.');
    v_definition:=replace(v_definition,'Формат: /market_sell ключ количество цена_за_штуку.','Формат: продать ключ количество цена_за_штуку.');
    v_definition:=replace(v_definition,'Просмотр: /market.','Просмотр: рынок.');
    v_definition:=replace(v_definition,'Формат: /market_buy UUID_объявления [количество].','Формат: купилот UUID_объявления [количество].');
    v_definition:=replace(v_definition,'Добавить: /trigger add название | contains:фраза | reply:ответ','Добавить: триггер добавить название | содержит:фраза | ответ:текст');
    v_definition:=replace(v_definition,'Посмотреть: /trigger list.','Посмотреть: триггер список.');
    v_definition:=replace(v_definition,'Формат: /trigger add название | contains:фраза | reply:текст ИЛИ grant:число.','Формат: триггер добавить название | содержит:фраза | ответ:текст ИЛИ жетоны:число.');
    v_definition:=replace(v_definition,'Формат: /trigger join_add название | reply:приветствие.','Формат: триггер приветствие название | ответ:приветствие.');
    v_definition:=replace(v_definition,'ID из /trigger list.','ID из команды «триггер список».');
    v_definition:=replace(v_definition,'Управление: /trigger list; /trigger add название | contains:фраза | reply:ответ; /trigger del ID.','Управление: триггер список; триггер добавить название | содержит:фраза | ответ:текст; триггер удалить ID.');

    -- Social mini-games.
    v_definition:=replace(v_definition,'Формат: /random [от 0] [до 1000000].','Формат: рандом [от 0] [до 1000000].');
    v_definition:=replace(v_definition,'Формат: /choose вариант 1 | вариант 2 (от 2 до 10 непустых вариантов).','Формат: выбери вариант 1 | вариант 2 (от 2 до 10 непустых вариантов).');
    v_definition:=replace(v_definition,'Формат: /say текст (1–1000 символов).','Формат: сказать текст (1–1000 символов).');
    v_definition:=replace(v_definition,$old$Укажи участника группы: /'||v_command||' UUID или @username.$old$,$new$Укажи участника группы через @username.$new$);
    v_definition:=replace(v_definition,'Действия: /hug, /pat, /tea, /highfive, /handshake, /congrats, /praise, /apologize @username.','Действия: обними, погладь, чай, дайпять, рукопожатие, поздравь, похвали, извинись @username.');
    v_definition:=replace(v_definition,'Формат: /roll или /dice [число граней от 2 до 1000].','Формат: брось или кубик [число граней от 2 до 1000].');

    if r.proname='rim_zladen_handle_menu_message' then
      v_definition:=replace(v_definition,
        '  insert into public.chat_messages(conversation_id,sender_id,body,client_message_id)',
        '  v_reply:=v_reply||E''\\n\\n''||''Команды вводятся обычными русскими словами, без слеша. Старый формат со слешем тоже поддерживается.'';'||E'\\n'||
        '  insert into public.chat_messages(conversation_id,sender_id,body,client_message_id)');
    end if;

    if v_definition<>v_original then execute v_definition; end if;
  end loop;
end;
$copy$;
