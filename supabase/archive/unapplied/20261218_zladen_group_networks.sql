-- Zlydia community networks: link opted-in RIM groups to existing clans and expose a privacy-safe catalog.
-- Group links never add members to other groups and never propagate moderation actions.

create table if not exists public.rim_zladen_clan_groups (
  clan_id uuid not null references public.rim_zladen_clans(id) on delete cascade,
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  linked_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  primary key (clan_id, conversation_id)
);

create index if not exists rim_zladen_clan_groups_conversation_idx
  on public.rim_zladen_clan_groups (conversation_id, clan_id);

alter table public.rim_zladen_clan_groups enable row level security;
revoke all on public.rim_zladen_clan_groups from public, anon, authenticated;

comment on table public.rim_zladen_clan_groups is
  'Explicit opt-in links between Zlydia clans and RIM group conversations. Does not grant group membership or propagate moderation.';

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
  v_subaction text;
  v_rows integer;
  v_group_count integer;
begin
  if not private.rim_zladen_is_command(new.body) then return new; end if;
  if new.sender_id is null or coalesce(new.body, '') = '' then return new; end if;
  select * into v_bot from public.rim_system_bot_registry where bot_key = 'zladen' and is_active is true;
  if not found or v_bot.bot_user_id is null or new.sender_id = v_bot.bot_user_id then return new; end if;
  select * into v_conversation from public.conversations where id = new.conversation_id;
  if not found or v_conversation.type <> 'group' or coalesce(v_conversation.e2e_mode, 'off') <> 'off' or coalesce(v_conversation.is_secret, false) then return new; end if;
  if not exists (select 1 from public.conversation_members where conversation_id = new.conversation_id and user_id = v_bot.bot_user_id) then return new; end if;
  if exists (select 1 from public.rim_system_bot_installs where user_id = new.sender_id and bot_key = 'zladen' and state in ('blocked', 'unsubscribed')) then return new; end if;

  v_token := private.rim_zladen_command_token(new.body);
  if v_token !~ '^[/!.]' then return new; end if;
  v_token := regexp_replace(v_token, '^[/!.]', '');
  v_token := regexp_replace(v_token, '@' || coalesce(v_bot.username, 'zladen_bot') || '$', '');
  if v_token <> 'clan' then return new; end if;
  v_rest := private.rim_zladen_command_rest(new.body);
  v_action := case lower(split_part(v_rest, ' ', 1))
    when 'каталог' then 'catalog'
    when 'топ' then 'top'
    when 'группа' then 'group'
    when 'группы' then 'groups'
    else lower(split_part(v_rest, ' ', 1))
  end;

  if v_action in ('', 'help', 'menu') then
    v_reply := 'Сообщества Злыди:' || E'\n' ||
      'клан создать slug | название | описание — создать сообщество' || E'\n' ||
      'клан вступить slug — вступить в публичное сообщество' || E'\n' ||
      'клан каталог — каталог публичных сообществ и связанных групп' || E'\n' ||
      'клан группы slug — список групп сообщества' || E'\n' ||
      'клан группа связать slug — связать эту группу (нужны права администратора группы и лидера сообщества)' || E'\n' ||
      'клан группа отвязать slug — удалить связь' || E'\n' ||
      'клан пригласить — создать приглашение' || E'\n' ||
      'клан выйти — покинуть сообщество' || E'\n' ||
      'клан информация [slug] — информация о сообществе' || E'\n' ||
      'клан топ — рейтинг публичных сообществ' || E'\n' ||
      'клан доступ публичный|закрытый — доступ к сообществу' || E'\n' ||
      'клан кик UUID — исключить участника' || E'\n' ||
      'клан назначить UUID — назначить заместителя' || E'\n' ||
      'клан удалить — удалить сообщество';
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
  elsif v_action = 'catalog' then
    select string_agg(
      rn::text || '. ' || name || ' (@' || slug || ') — ' ||
      member_count::text || ' участ. · ' || group_count::text || ' групп',
      E'\n' order by rn
    )
    into v_lines
    from (
      select
        row_number() over(order by count(distinct m.user_id) desc, c.created_at asc) rn,
        c.name,
        c.slug,
        count(distinct m.user_id) member_count,
        count(distinct cg.conversation_id) filter (where g.id is not null) group_count
      from public.rim_zladen_clans c
      left join public.rim_zladen_clan_members m on m.clan_id = c.id
      left join public.rim_zladen_clan_groups cg on cg.clan_id = c.id
      left join public.conversations g
        on g.id = cg.conversation_id
       and g.type = 'group'
       and coalesce(g.e2e_mode, 'off') = 'off'
       and coalesce(g.is_secret, false) is false
       and coalesce(g.is_private, true) is false
      where c.is_public is true
      group by c.id
      order by count(distinct m.user_id) desc, c.created_at asc
      limit 20
    ) catalog_rows;
    v_reply := 'Каталог публичных сообществ:' || E'\n' ||
      coalesce(v_lines, 'Пока нет публичных сообществ.');

  elsif v_action = 'groups' then
    v_slug := lower(nullif(split_part(v_rest, ' ', 2), ''));
    if v_slug is null then
      v_reply := 'Формат: клан группы slug.';
    else
      select c.* into v_clan
      from public.rim_zladen_clans c
      where c.slug = v_slug
        and (
          c.is_public is true
          or exists (
            select 1 from public.rim_zladen_clan_members m
            where m.clan_id = c.id and m.user_id = new.sender_id
          )
        );
      if not found then
        v_reply := 'Сообщество не найдено или его каталог закрыт.';
      else
        select string_agg(
          '• ' || coalesce(nullif(g.title, ''), 'Группа') || ' — ' ||
          member_counts.member_count::text || ' участ.',
          E'\n' order by coalesce(g.title, '')
        )
        into v_lines
        from public.rim_zladen_clan_groups cg
        join public.conversations g on g.id = cg.conversation_id
        left join lateral (
          select count(*)::integer as member_count
          from public.conversation_members cm
          where cm.conversation_id = g.id
        ) member_counts on true
        where cg.clan_id = v_clan.id
          and g.type = 'group'
          and coalesce(g.e2e_mode, 'off') = 'off'
          and coalesce(g.is_secret, false) is false
          and (v_clan.is_public is false or coalesce(g.is_private, true) is false);
        v_reply := 'Группы сообщества «' || v_clan.name || '»:' || E'\n' ||
          coalesce(v_lines, 'Пока нет связанных групп.');
      end if;
    end if;

  elsif v_action = 'group' then
    v_subaction := lower(split_part(v_rest, ' ', 2));
    v_subaction := case v_subaction
      when 'связать' then 'link'
      when 'отвязать' then 'unlink'
      else v_subaction
    end;
    v_slug := lower(nullif(split_part(v_rest, ' ', 3), ''));
    if v_subaction not in ('link', 'unlink') or v_slug is null then
      v_reply := 'Формат: клан группа связать slug или клан группа отвязать slug.';
    else
      select c.* into v_clan
      from public.rim_zladen_clans c
      join public.rim_zladen_clan_members m on m.clan_id = c.id
      where c.slug = v_slug
        and m.user_id = new.sender_id
        and m.clan_role in ('leader', 'deputy')
      limit 1;

      if not found then
        v_reply := 'Связывать группы может только лидер или заместитель этого сообщества.';
      elsif v_conversation.created_by is distinct from new.sender_id
        and not exists (
          select 1 from public.conversation_members cm
          where cm.conversation_id = new.conversation_id
            and cm.user_id = new.sender_id
            and cm.role in ('owner', 'admin')
        ) then
        v_reply := 'Для управления связью нужны права владельца или администратора этой группы.';
      elsif v_clan.is_public is true and coalesce(v_conversation.is_private, true) is true then
        v_reply := 'Публичное сообщество может включать только открытые группы.';
      elsif v_subaction = 'link' then
        insert into public.rim_zladen_clan_groups(clan_id, conversation_id, linked_by)
        values (v_clan.id, new.conversation_id, new.sender_id)
        on conflict (clan_id, conversation_id) do nothing;
        get diagnostics v_rows = row_count;
        v_reply := case when v_rows > 0
          then 'Группа «' || coalesce(v_conversation.title, 'Группа') || '» добавлена в сообщество «' || v_clan.name || '».'
          else 'Эта группа уже связана с сообществом «' || v_clan.name || '».'
        end;
      else
        delete from public.rim_zladen_clan_groups
        where clan_id = v_clan.id and conversation_id = new.conversation_id;
        get diagnostics v_rows = row_count;
        v_reply := case when v_rows > 0
          then 'Связь группы с сообществом «' || v_clan.name || '» удалена.'
          else 'Эта группа не связана с сообществом «' || v_clan.name || '».'
        end;
      end if;
    end if;

  elsif v_action = 'visibility' then
    v_role := lower(split_part(v_rest, ' ', 2));
    v_role := case v_role when 'публичный' then 'public' when 'открытый' then 'public' when 'закрытый' then 'private' else v_role end;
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
$function$


revoke all on function private.rim_zladen_handle_clan_commands() from public, anon, authenticated;
comment on function private.rim_zladen_handle_clan_commands() is
  'Zlydia clan/community command handler. Russian and legacy aliases; only ordinary non-secret groups; links require both clan leadership and group admin rights.';
