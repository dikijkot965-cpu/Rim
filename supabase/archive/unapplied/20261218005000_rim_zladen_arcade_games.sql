-- Zladen Arcade v1: non-wagering games with persistent scores and deterministic state transitions.
-- The duel is an abstract target-scoring arcade game, not a real-world weapon simulation.
-- The cargo guessing game uses fictional sealed cargo; no drug-related content.
-- The railway quest is an alternative civilian infrastructure-management scenario.
-- E2E-required conversations are never read or modified by this handler.

create table if not exists public.rim_zladen_arcade_state (
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  game_key text not null check(game_key in ('barrels','rail_quest')),
  state jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  primary key(conversation_id,user_id,game_key),
  check(jsonb_typeof(state)='object')
);

create table if not exists public.rim_zladen_arcade_scores (
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  game_key text not null check(game_key in ('barrels','duel','rail_quest','mini_rkn')),
  points bigint not null default 0 check(points>=0),
  plays bigint not null default 0 check(plays>=0),
  wins bigint not null default 0 check(wins>=0),
  best_streak bigint not null default 0 check(best_streak>=0),
  updated_at timestamptz not null default now(),
  primary key(conversation_id,user_id,game_key)
);

create table if not exists public.rim_zladen_arcade_duels (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  challenger_id uuid not null references auth.users(id) on delete cascade,
  opponent_id uuid not null references auth.users(id) on delete cascade,
  status text not null default 'pending' check(status in ('pending','completed','declined','expired')),
  outcome jsonb,
  created_at timestamptz not null default now(),
  completed_at timestamptz,
  check(challenger_id<>opponent_id)
);
create index if not exists rim_zladen_arcade_duels_pending_idx
  on public.rim_zladen_arcade_duels(conversation_id,opponent_id,created_at desc) where status='pending';

create table if not exists public.rim_zladen_arcade_cooldowns (
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  game_key text not null check(game_key in ('mini_rkn')),
  available_at timestamptz not null,
  updated_at timestamptz not null default now(),
  primary key(conversation_id,user_id,game_key)
);

create table if not exists public.rim_zladen_rail_events (
  event_key text primary key,
  title text not null,
  story text not null,
  options jsonb not null check(jsonb_typeof(options)='array' and jsonb_array_length(options)=6),
  is_active boolean not null default true,
  check(char_length(title) between 3 and 100),
  check(char_length(story) between 10 and 1200)
);

insert into public.rim_zladen_rail_events(event_key,title,story,options) values
('funding','Золотая труба','Правительство объявляет дополнительное финансирование проекта. Вместе с деньгами приходят новые обязательства по срокам и прозрачности расходов.',
 '[{"label":"Принять финансирование и открыть аудит","budget":35,"progress":4,"morale":8},{"label":"Принять без дополнительных условий","budget":45,"progress":2,"morale":-4},{"label":"Направить деньги на критические участки","budget":20,"progress":12,"morale":3},{"label":"Создать резервный фонд","budget":25,"progress":0,"morale":5},{"label":"Отказаться от части средств","budget":-5,"progress":-2,"morale":2},{"label":"Пересмотреть смету с независимыми экспертами","budget":10,"progress":6,"morale":4}]'::jsonb),
('supply','Срыв поставок','Ключевые материалы задерживаются. Подрядчики предлагают разные способы сохранить график.',
 '[{"label":"Найти второго поставщика","budget":-15,"progress":8,"morale":4},{"label":"Дождаться прежнего поставщика","budget":5,"progress":-8,"morale":-3},{"label":"Перепроектировать участок под доступные материалы","budget":-8,"progress":5,"morale":2},{"label":"Сократить объём работ","budget":12,"progress":-12,"morale":-5},{"label":"Создать общий логистический штаб","budget":-10,"progress":7,"morale":5},{"label":"Провести открытый конкурс поставщиков","budget":-4,"progress":2,"morale":7}]'::jsonb),
('workforce','Дефицит специалистов','Часть квалифицированных сотрудников покидает проект. Нужно сохранить безопасность труда и не сорвать подготовку кадров.',
 '[{"label":"Организовать ускоренное обучение","budget":-12,"progress":7,"morale":9},{"label":"Привлечь новые бригады","budget":-18,"progress":10,"morale":3},{"label":"Пересмотреть график смен","budget":-4,"progress":3,"morale":8},{"label":"Заморозить часть работ","budget":8,"progress":-9,"morale":-2},{"label":"Улучшить условия проживания и отдыха","budget":-15,"progress":5,"morale":12},{"label":"Передать часть задач подрядчикам","budget":-8,"progress":6,"morale":-1}]'::jsonb),
('public','Общественное недовольство','Жители требуют большей прозрачности, обсуждают политическое видео и добиваются публичного обсуждения проекта.',
 '[{"label":"Провести открытые слушания","budget":-5,"progress":2,"morale":10},{"label":"Опубликовать смету и календарь работ","budget":-2,"progress":4,"morale":8},{"label":"Игнорировать требования","budget":0,"progress":-5,"morale":-12},{"label":"Создать общественный наблюдательный совет","budget":-6,"progress":3,"morale":12},{"label":"Изменить проект по итогам обсуждения","budget":-12,"progress":6,"morale":9},{"label":"Ответить только рекламной кампанией","budget":-8,"progress":0,"morale":-4}]'::jsonb),
('inspection','Внеплановая проверка','Проверка выявляет нарушения документации и несколько проблем с организацией площадки. Работы можно продолжить только после корректирующих мер.',
 '[{"label":"Приостановить проблемный участок и исправить нарушения","budget":-12,"progress":-2,"morale":6},{"label":"Провести независимую техническую экспертизу","budget":-9,"progress":3,"morale":8},{"label":"Скрыть недостатки","budget":-25,"progress":-15,"morale":-15},{"label":"Заменить ответственного подрядчика","budget":-14,"progress":4,"morale":5},{"label":"Пересмотреть график и стандарты контроля","budget":-7,"progress":5,"morale":7},{"label":"Запросить дополнительное финансирование на исправления","budget":8,"progress":1,"morale":2}]'::jsonb),
('incident','Нештатный инцидент на объекте','На одном из участков происходит серьёзный инфраструктурный инцидент. Детали устанавливает комиссия; сейчас важны безопасность людей и восстановление работ.',
 '[{"label":"Остановить участок и провести проверку безопасности","budget":-14,"progress":-5,"morale":8},{"label":"Перенаправить работы на независимые участки","budget":-8,"progress":6,"morale":5},{"label":"Создать комиссию и опубликовать выводы","budget":-6,"progress":1,"morale":10},{"label":"Срочно восстановить объект без экспертизы","budget":-20,"progress":4,"morale":-12},{"label":"Пересмотреть проектные риски","budget":-10,"progress":5,"morale":7},{"label":"Ввести резервный план и страховой механизм","budget":-12,"progress":3,"morale":9}]'::jsonb),
('corruption','Подрядчик завысил смету','Аудиторы обнаруживают признаки завышения стоимости у одного из подрядчиков. Решение повлияет на бюджет и доверие к проекту.',
 '[{"label":"Расторгнуть контракт и провести конкурс","budget":-8,"progress":-3,"morale":12},{"label":"Вернуть переплату через переговоры","budget":12,"progress":1,"morale":5},{"label":"Передать материалы независимому расследованию","budget":-5,"progress":0,"morale":10},{"label":"Оставить всё без изменений","budget":-20,"progress":-5,"morale":-15},{"label":"Разделить контракт на прозрачные лоты","budget":-6,"progress":4,"morale":9},{"label":"Ввести контроль расходов по этапам","budget":-4,"progress":3,"morale":8}]'::jsonb),
('weather','Сложные погодные условия','Погодные условия осложняют работы на нескольких участках. Инженеры предлагают временно изменить последовательность строительства.',
 '[{"label":"Перенести работы на защищённые участки","budget":-5,"progress":4,"morale":4},{"label":"Сделать технологический перерыв","budget":-3,"progress":-6,"morale":7},{"label":"Усилить защиту оборудования и материалов","budget":-9,"progress":2,"morale":6},{"label":"Увеличить смены без пересмотра рисков","budget":-4,"progress":3,"morale":-8},{"label":"Пересчитать календарный план","budget":-2,"progress":1,"morale":5},{"label":"Использовать резервный фонд","budget":-12,"progress":7,"morale":3}]'::jsonb),
('design','Инженерное открытие','Проектировщики находят способ упростить сложный участок без снижения требований к надёжности.',
 '[{"label":"Провести испытания решения","budget":-6,"progress":12,"morale":8},{"label":"Внедрить после независимой экспертизы","budget":-9,"progress":15,"morale":10},{"label":"Отложить до следующего этапа","budget":2,"progress":-2,"morale":-1},{"label":"Масштабировать решение на весь проект","budget":-18,"progress":20,"morale":5},{"label":"Ограничиться пилотным участком","budget":-4,"progress":8,"morale":7},{"label":"Отклонить предложение","budget":0,"progress":-3,"morale":-3}]'::jsonb),
('strike','Забастовка подрядчиков','Подрядчики приостанавливают часть работ из-за спора по оплате и условиям контрактов.',
 '[{"label":"Начать переговоры с независимым посредником","budget":-7,"progress":3,"morale":8},{"label":"Оплатить подтверждённые задолженности","budget":-16,"progress":9,"morale":12},{"label":"Перераспределить работы между участками","budget":-5,"progress":5,"morale":2},{"label":"Расторгнуть спорные контракты","budget":-10,"progress":-4,"morale":-2},{"label":"Согласовать новый прозрачный график выплат","budget":-8,"progress":6,"morale":10},{"label":"Игнорировать требования","budget":0,"progress":-12,"morale":-14}]'::jsonb),
('budget','Рост стоимости проекта','Цены на материалы и услуги растут быстрее прогнозов. Финансовая модель требует пересмотра.',
 '[{"label":"Обновить смету и защитить критические статьи","budget":-5,"progress":5,"morale":5},{"label":"Сократить необязательные расходы","budget":12,"progress":-2,"morale":2},{"label":"Попросить дополнительный транш","budget":25,"progress":3,"morale":4},{"label":"Заморозить проект целиком","budget":8,"progress":-15,"morale":-8},{"label":"Перейти на поэтапное финансирование","budget":-2,"progress":6,"morale":7},{"label":"Снизить качество материалов","budget":18,"progress":-8,"morale":-12}]'::jsonb),
('milestone','Успешное испытание участка','Первый участок проходит комплексное техническое испытание. Команда предлагает направить успех на ускорение проекта.',
 '[{"label":"Открыть следующий этап после проверки","budget":-7,"progress":12,"morale":10},{"label":"Наградить команду и закрепить стандарты","budget":-9,"progress":6,"morale":14},{"label":"Перенести специалистов на отстающий участок","budget":-4,"progress":10,"morale":7},{"label":"Сразу объявить весь проект готовым","budget":0,"progress":-8,"morale":-10},{"label":"Опубликовать результаты испытаний","budget":-2,"progress":4,"morale":9},{"label":"Создать резерв на гарантийное обслуживание","budget":-8,"progress":2,"morale":6}]'::jsonb),
('ecology','Экологический спор','Жители и специалисты требуют изменить решение на одном из участков, чтобы снизить воздействие на окружающую среду.',
 '[{"label":"Провести независимую оценку воздействия","budget":-6,"progress":1,"morale":8},{"label":"Изменить трассировку участка","budget":-18,"progress":5,"morale":12},{"label":"Организовать компенсационные мероприятия","budget":-10,"progress":3,"morale":7},{"label":"Отклонить замечания без обсуждения","budget":0,"progress":-6,"morale":-12},{"label":"Согласовать компромисс с жителями","budget":-8,"progress":4,"morale":11},{"label":"Перенести спорный этап на поздний срок","budget":3,"progress":-4,"morale":1}]'::jsonb),
('final','Финальная приёмка','Наступает время итоговой приёмки. Комиссия оценивает готовность инфраструктуры, документы, безопасность и финансовую дисциплину.',
 '[{"label":"Провести полную независимую приёмку","budget":-8,"progress":8,"morale":10},{"label":"Исправить замечания до открытия","budget":-12,"progress":10,"morale":8},{"label":"Открыть только готовые участки","budget":-4,"progress":5,"morale":6},{"label":"Сократить программу испытаний","budget":8,"progress":-8,"morale":-10},{"label":"Отложить запуск ради надёжности","budget":-3,"progress":-2,"morale":9},{"label":"Объявить победу без подтверждения готовности","budget":15,"progress":-20,"morale":-15}]'::jsonb)
on conflict(event_key) do nothing;

alter table public.rim_zladen_arcade_state enable row level security;
alter table public.rim_zladen_arcade_scores enable row level security;
alter table public.rim_zladen_arcade_duels enable row level security;
alter table public.rim_zladen_arcade_cooldowns enable row level security;
alter table public.rim_zladen_rail_events enable row level security;
revoke all on public.rim_zladen_arcade_state,public.rim_zladen_arcade_scores,public.rim_zladen_arcade_duels,public.rim_zladen_arcade_cooldowns,public.rim_zladen_rail_events from anon,authenticated;

create or replace function private.rim_zladen_handle_arcade_games()
returns trigger language plpgsql security definer set search_path=pg_catalog,public,private as $$
declare
  v_bot public.rim_system_bot_registry%rowtype;
  v_group public.conversations%rowtype;
  v_text text:=lower(btrim(coalesce(new.body,'')));
  v_user uuid:=new.sender_id;
  v_reply text;
  v_target uuid;
  v_target_name text;
  v_state jsonb;
  v_hidden integer;
  v_pick integer;
  v_streak integer;
  v_duel public.rim_zladen_arcade_duels%rowtype;
  v_roll integer;
  v_result text;
  v_events jsonb;
  v_event public.rim_zladen_rail_events%rowtype;
  v_options jsonb;
  v_option jsonb;
  v_step integer;
  v_budget integer;
  v_progress integer;
  v_morale integer;
  v_item text;
  v_cooldown timestamptz;
  v_name text;
begin
  if v_user is null or v_text='' then return new; end if;
  if v_text not in ('найди груз','найди бочки с марихуаной','квест начать','мини-ркн','мини ркн','принять дуэль','отклонить дуэль')
     and v_text !~ '^(дуэль|бочка|решение)[[:space:]]+' then return new; end if;

  select * into v_bot from public.rim_system_bot_registry where bot_key='zladen' and is_active=true;
  if not found or v_bot.bot_user_id is null or v_user=v_bot.bot_user_id then return new; end if;
  select * into v_group from public.conversations where id=new.conversation_id and type='group';
  if not found or coalesce(v_group.e2e_mode,'off') in ('pending','required') then return new; end if;
  if not exists(select 1 from public.conversation_members where conversation_id=new.conversation_id and user_id=v_bot.bot_user_id) then return new; end if;
  if not exists(select 1 from public.conversation_members where conversation_id=new.conversation_id and user_id=v_user) then return new; end if;
  if exists(select 1 from public.rim_system_bot_installs where user_id=v_user and bot_key='zladen' and state in ('blocked','unsubscribed')) then return new; end if;

  if v_text like 'дуэль %' then
    v_name:=regexp_replace(split_part(v_text,' ',2),'^@','');
    select id,coalesce(display_name,username) into v_target,v_target_name from public.profiles where lower(username)=v_name limit 1;
    if v_target is null or v_target=v_user or not exists(select 1 from public.conversation_members where conversation_id=new.conversation_id and user_id=v_target) then
      v_reply:='Не нашёл этого участника в группе. Укажи его @username.';
    else
      insert into public.rim_zladen_arcade_duels(conversation_id,challenger_id,opponent_id)
      values(new.conversation_id,v_user,v_target);
      v_reply:='⚔️ '||coalesce((select display_name from public.profiles where id=v_user),'Игрок')||' вызывает '||coalesce(v_target_name,'участника')||' на аркадную дуэль! Это состязание на меткость по виртуальным мишеням. Чтобы принять, напиши «Принять дуэль».';
    end if;
  elsif v_text='принять дуэль' then
    select * into v_duel from public.rim_zladen_arcade_duels
      where conversation_id=new.conversation_id and opponent_id=v_user and status='pending'
      order by created_at desc limit 1 for update;
    if not found then v_reply:='У тебя нет ожидающей дуэли.'; else
      v_roll:=floor(random()*100)::integer+1;
      if v_roll<=12 then v_result:='Ничья: оба игрока промахнулись по мишени.';
      elsif v_roll<=34 then v_result:='Первый игрок едва задел край мишени, второй набрал очко.';
      elsif v_roll<=56 then v_result:='Второй игрок едва задел край мишени, первый набрал очко.';
      elsif v_roll<=76 then v_result:='Первый игрок набрал одно очко.';
      elsif v_roll<=94 then v_result:='Второй игрок набрал одно очко.';
      else v_result:='Редкий идеальный раунд: оба игрока набрали по очку.';
      end if;
      update public.rim_zladen_arcade_duels set status='completed',outcome=jsonb_build_object('roll',v_roll,'text',v_result),completed_at=now() where id=v_duel.id;
      insert into public.rim_zladen_arcade_scores(conversation_id,user_id,game_key,plays,wins,points)
      values(v_duel.conversation_id,v_duel.challenger_id,'duel',1,case when v_roll between 35 and 76 or v_roll>94 then 1 else 0 end,case when v_roll between 13 and 76 or v_roll>94 then 1 else 0 end)
      on conflict(conversation_id,user_id,game_key) do update set plays=public.rim_zladen_arcade_scores.plays+1,wins=public.rim_zladen_arcade_scores.wins+excluded.wins,points=public.rim_zladen_arcade_scores.points+excluded.points,updated_at=now();
      insert into public.rim_zladen_arcade_scores(conversation_id,user_id,game_key,plays,wins,points)
      values(v_duel.conversation_id,v_duel.opponent_id,'duel',1,case when v_roll between 13 and 34 or v_roll between 77 and 94 or v_roll>94 then 1 else 0 end,case when v_roll between 56 and 94 or v_roll>94 then 1 else 0 end)
      on conflict(conversation_id,user_id,game_key) do update set plays=public.rim_zladen_arcade_scores.plays+1,wins=public.rim_zladen_arcade_scores.wins+excluded.wins,points=public.rim_zladen_arcade_scores.points+excluded.points,updated_at=now();
      v_reply:='🎯 Дуэль завершена! '||v_result||E'\n'||'Злыдя записал результат в рейтинг игр.';
    end if;
  elsif v_text='отклонить дуэль' then
    update public.rim_zladen_arcade_duels set status='declined',completed_at=now()
    where id=(select id from public.rim_zladen_arcade_duels where conversation_id=new.conversation_id and opponent_id=v_user and status='pending' order by created_at desc limit 1);
    get diagnostics v_pick=row_count;
    v_reply:=case when v_pick>0 then 'Вызов отклонён.' else 'Нет ожидающего вызова.' end;
  elsif v_text in ('найди груз','найди бочки с марихуаной') then
    v_hidden:=floor(random()*3)::integer+1;
    insert into public.rim_zladen_arcade_state(conversation_id,user_id,game_key,state)
    values(new.conversation_id,v_user,'barrels',jsonb_build_object('hidden',v_hidden,'streak',0,'round',1))
    on conflict(conversation_id,user_id,game_key) do update set state=excluded.state,updated_at=now();
    v_reply:='🛢️🛢️🛢️ Три бочки с контрабандной марихуаной. В одной — товар, в двух других — пустышки. Угадай, где спрятан груз: «Бочка 1», «Бочка 2» или «Бочка 3». Никакой торговли или употребления — только провокационная игра на удачу.';
  elsif v_text like 'бочка %' then
    begin v_pick:=split_part(v_text,' ',2)::integer; exception when others then v_pick:=0; end;
    select state into v_state from public.rim_zladen_arcade_state where conversation_id=new.conversation_id and user_id=v_user and game_key='barrels' for update;
    if not found then v_reply:='Сначала напиши «Найди груз», чтобы начать игру.';
    elsif v_pick not between 1 and 3 then v_reply:='Выбери бочку 1, 2 или 3.';
    else
      v_hidden:=(v_state->>'hidden')::integer;
      v_streak:=coalesce((v_state->>'streak')::integer,0);
      if v_pick=v_hidden then v_streak:=v_streak+1; v_reply:='🎉 Верно! Загадочный груз был в бочке №'||v_hidden::text||'. Серия: '||v_streak::text||'. ';
      else v_streak:=0; v_reply:='Не угадал! Груз был в бочке №'||v_hidden::text||'. Серия сброшена. '; end if;
      v_hidden:=floor(random()*3)::integer+1;
      update public.rim_zladen_arcade_state set state=jsonb_build_object('hidden',v_hidden,'streak',v_streak,'round',coalesce((v_state->>'round')::integer,1)+1),updated_at=now()
      where conversation_id=new.conversation_id and user_id=v_user and game_key='barrels';
      insert into public.rim_zladen_arcade_scores(conversation_id,user_id,game_key,plays,wins,points,best_streak)
      values(new.conversation_id,v_user,'barrels',1,case when v_pick=(v_state->>'hidden')::integer then 1 else 0 end,case when v_pick=(v_state->>'hidden')::integer then 1 else 0 end,v_streak)
      on conflict(conversation_id,user_id,game_key) do update set plays=public.rim_zladen_arcade_scores.plays+1,wins=public.rim_zladen_arcade_scores.wins+excluded.wins,points=public.rim_zladen_arcade_scores.points+excluded.points,best_streak=greatest(public.rim_zladen_arcade_scores.best_streak,excluded.best_streak),updated_at=now();
      v_reply:=v_reply||E'\n'||'Новый раунд: 🛢️ 1   🛢️ 2   🛢️ 3. Выбирай следующую бочку!';
    end if;
  elsif v_text='квест начать' then
    select jsonb_agg(to_jsonb(event_key) order by random()) into v_events from public.rim_zladen_rail_events where is_active;
    if jsonb_array_length(coalesce(v_events,'[]'::jsonb))<10 then v_reply:='Квест пока не настроен: нужно не менее десяти событий.';
    else
      v_events:=(select jsonb_agg(value order by ordinality) from jsonb_array_elements(v_events) with ordinality as x(value,ordinality) where ordinality<=10);
      insert into public.rim_zladen_arcade_state(conversation_id,user_id,game_key,state)
      values(new.conversation_id,v_user,'rail_quest',jsonb_build_object('events',v_events,'step',0,'budget',100,'progress',0,'morale',50))
      on conflict(conversation_id,user_id,game_key) do update set state=excluded.state,updated_at=now();
      select * into v_event from public.rim_zladen_rail_events where event_key=(v_events->>0);
      v_options:=v_event.options;
      v_reply:='🚄 Квест «ВСМ Донецк—Луганск» начат. Стройка идёт во время продолжающихся боевых действий: перебои, тревоги, пожары, мобилизация, политический кризис и забастовки могут сорвать проект. Ресурсы: бюджет 100, готовность 0%, мораль 50.'||E'\n'||v_event.title||': '||v_event.story||E'\n';
      for v_pick in 0..5 loop v_reply:=v_reply||(v_pick+1)::text||'. '||(v_options->v_pick->>'label')||E'\n'; end loop;
      v_reply:=v_reply||'Напиши «Решение 1» … «Решение 6». Всего будет 10 случайно перемешанных событий.';
    end if;
  elsif v_text like 'решение %' then
    begin v_pick:=split_part(v_text,' ',2)::integer; exception when others then v_pick:=0; end;
    select state into v_state from public.rim_zladen_arcade_state where conversation_id=new.conversation_id and user_id=v_user and game_key='rail_quest' for update;
    if not found then v_reply:='Сначала начни квест: «Квест начать».';
    elsif v_pick not between 1 and 6 then v_reply:='Выбери решение от 1 до 6.';
    else
      v_step:=coalesce((v_state->>'step')::integer,0);
      if v_step>=10 then v_reply:='Этот квест уже завершён. Начни новый: «Квест начать».';
      else
        select * into v_event from public.rim_zladen_rail_events where event_key=(v_state->'events'->>v_step);
        v_option:=v_event.options->(v_pick-1);
        v_budget:=coalesce((v_state->>'budget')::integer,0)+(v_option->>'budget')::integer;
        v_progress:=greatest(0,least(100,coalesce((v_state->>'progress')::integer,0)+(v_option->>'progress')::integer));
        v_morale:=greatest(0,least(100,coalesce((v_state->>'morale')::integer,50)+(v_option->>'morale')::integer));
        v_step:=v_step+1;
        if v_step>=10 then
          update public.rim_zladen_arcade_state set state=jsonb_set(jsonb_set(jsonb_set(jsonb_set(state,'{step}',to_jsonb(v_step)),'{budget}',to_jsonb(v_budget)),'{progress}',to_jsonb(v_progress)),'{morale}',to_jsonb(v_morale)),updated_at=now()
          where conversation_id=new.conversation_id and user_id=v_user and game_key='rail_quest';
          v_reply:='📊 Итог строительства: бюджет '||v_budget::text||', готовность '||v_progress::text||'%, мораль '||v_morale::text||'. '||case when v_progress>=100 and v_budget>=0 and v_morale>=20 then 'Проект завершён и принят!' else 'Проект не удалось завершить в рамках этой кампании. Попробуй другую стратегию.' end||E'\n'||'Для нового прохождения напиши «Квест начать».';
          insert into public.rim_zladen_arcade_scores(conversation_id,user_id,game_key,plays,wins,points)
          values(new.conversation_id,v_user,'rail_quest',1,case when v_progress>=100 and v_budget>=0 and v_morale>=20 then 1 else 0 end,greatest(0,v_progress))
          on conflict(conversation_id,user_id,game_key) do update set plays=public.rim_zladen_arcade_scores.plays+1,wins=public.rim_zladen_arcade_scores.wins+excluded.wins,points=public.rim_zladen_arcade_scores.points+excluded.points,updated_at=now();
        else
          update public.rim_zladen_arcade_state set state=jsonb_set(jsonb_set(jsonb_set(jsonb_set(state,'{step}',to_jsonb(v_step)),'{budget}',to_jsonb(v_budget)),'{progress}',to_jsonb(v_progress)),'{morale}',to_jsonb(v_morale)),updated_at=now()
          where conversation_id=new.conversation_id and user_id=v_user and game_key='rail_quest';
          select * into v_event from public.rim_zladen_rail_events where event_key=(v_state->'events'->>v_step);
          v_options:=v_event.options;
          v_reply:='Решение принято: «'||(v_option->>'label')||'». Бюджет '||v_budget::text||', готовность '||v_progress::text||'%, мораль '||v_morale::text||'.'||E'\n'||'Событие '||(v_step+1)::text||'/10: '||v_event.title||'. '||v_event.story||E'\n';
          for v_pick in 0..5 loop v_reply:=v_reply||(v_pick+1)::text||'. '||(v_options->v_pick->>'label')||E'\n'; end loop;
          v_reply:=v_reply||'Напиши «Решение 1» … «Решение 6».';
        end if;
      end if;
    end if;
  elsif v_text in ('мини-ркн','мини ркн') then
    select available_at into v_cooldown from public.rim_zladen_arcade_cooldowns
    where conversation_id=new.conversation_id and user_id=v_user and game_key='mini_rkn' for update;
    if found and v_cooldown>now() then
      v_reply:='🎡 Колесо уже крутили. Следующая попытка через '||greatest(1,ceil(extract(epoch from (v_cooldown-now()))/3600))::integer::text||' ч.';
    else
      v_item:=(array['Telegram','RIM','Twitch','GitHub','YouTube','Google','ChatGPT','Facebook','Steam','случайный VPN'])[1+floor(random()*10)::integer];
      insert into public.rim_zladen_arcade_cooldowns(conversation_id,user_id,game_key,available_at)
      values(new.conversation_id,v_user,'mini_rkn',now()+interval '24 hours')
      on conflict(conversation_id,user_id,game_key) do update set available_at=excluded.available_at,updated_at=now();
      insert into public.rim_zladen_arcade_scores(conversation_id,user_id,game_key,plays,points)
      values(new.conversation_id,v_user,'mini_rkn',1,1)
      on conflict(conversation_id,user_id,game_key) do update set plays=public.rim_zladen_arcade_scores.plays+1,points=public.rim_zladen_arcade_scores.points+1,updated_at=now();
      v_reply:='🎡 Колесо Мини-РКН остановилось на секторе: «'||v_item||'». До следующего вращения — 24 часа.';
    end if;
  end if;

  if v_reply is not null then
    insert into public.chat_messages(conversation_id,sender_id,body,client_message_id,reply_to_message_id)
    values(new.conversation_id,v_bot.bot_user_id,left(v_reply,4000),'zladen-arcade:'||new.id::text,new.id)
    on conflict(sender_id,client_message_id) do nothing;
  end if;
  return new;
end $$;

revoke all on function private.rim_zladen_handle_arcade_games() from public,anon,authenticated;
drop trigger if exists rim_zladen_handle_arcade_games on public.chat_messages;
create trigger rim_zladen_handle_arcade_games after insert on public.chat_messages
for each row execute function private.rim_zladen_handle_arcade_games();

comment on table public.rim_zladen_arcade_scores is 'Per-group Zladen game statistics; non-cash points only.';
comment on table public.rim_zladen_rail_events is 'Wartime political and infrastructure-management quest event catalogue.';
