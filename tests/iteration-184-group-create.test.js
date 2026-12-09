import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = path => readFile(new URL('../' + path, import.meta.url), 'utf8');

test('one shared community surface owns group and channel creation UI', async () => {
  const groups = await read('src/composition/groups-surface.js');
  const channels = await read('src/composition/channels-surface.js');
  const community = await read('src/composition/community-creation-surface.js');
  const [html, app] = await Promise.all([read('index.html'), read('src/app.js')]);
  assert.doesNotMatch(groups, /rimOpenGroupCreate|rimCreateGroup|data-rim-group-create-submit/);
  assert.doesNotMatch(channels, /rimCreateChannel|data-rim-channel-create-submit/);
  assert.match(community, /win\.rimOpenCommunityCreate = open/);
  assert.match(html, /id="rimCreateFab"/);
  assert.ok(app.includes('import { bindCommunityCreationSurface }'));
  assert.ok(app.includes('bindCommunityCreationSurface({'));
  assert.doesNotMatch(html, /data-create="(?:group|channel)"/);
});

test('atomic group RPC records creator, owner role and selected privacy before returning', async () => {
  const sql = await read('supabase/migrations/20261128063856_rim_iteration_184_atomic_group_creation.sql');
  assert.match(sql, /created_by, is_private, avatar_path/i);
  assert.match(sql, /values\s*\('group',\s*v_title,\s*v_user_id,\s*coalesce\(p_is_private, true\),\s*p_avatar_path\)/i);
  assert.match(sql, /values\s*\(v_conversation_id,\s*v_user_id,\s*'owner'\)/i);
  assert.match(sql, /grant execute on function public\.rim_create_group_chat\(text, uuid\[\], boolean, text\) to authenticated/i);
  assert.match(sql, /revoke all on function public\.rim_create_group_chat\(text, uuid\[\], boolean, text\) from public, anon/i);
});

test('group command calls the atomic RPC rather than creating a member-owned group then patching settings', async () => {
  const service = await read('src/application/group-command-service.js');
  assert.match(service, /rpc\('rim_create_group_chat_v2'/);
  assert.match(service, /p_is_private:\s*!isPublic/);
  const create = service.slice(service.indexOf('async create('), service.indexOf('async joinPublic('));
  assert.doesNotMatch(create, /rpc\('rim_group_update_settings'/);
});

test('direct chats expose lock-free secret creation through menu, profile and create picker', async () => {
  const [app, info, social, creation, html] = await Promise.all([
    read('src/app.js'),
    read('src/application/chat-info-controller.js'),
    read('src/composition/social-surface.js'),
    read('src/composition/community-creation-surface.js'),
    read('index.html')
  ]);
  assert.match(app, /data-rim-chat-menu-action="secret"/);
  assert.ok(app.includes('startSecretChatWith') && app.includes('peerId'));
  assert.doesNotMatch(info, /create-secret-chat|startSecretChatWith/);
  assert.ok(social.includes('win.newSecretDirectChat = openSecretDirectPicker'));
  assert.match(social, /data-rim-secret-direct-search/);
  assert.ok(creation.includes('win.newSecretDirectChat?.()'));
  assert.doesNotMatch(html, /rimE2EVerifyBtn/);
});

test('channel moderation metadata is readable only through a manager-scoped RLS policy', async () => {
  const sql = await read('supabase/migrations/20261128064858_rim_iteration_184_channel_moderation_read_policy.sql');
  assert.match(sql, /for select\s+to authenticated/i);
  assert.match(sql, /using \(public\.app_can_manage_channel\(channel_id\)\)/i);
  assert.match(sql, /revoke select on table public\.channel_member_moderation from public, anon/i);
  assert.match(sql, /grant select on table public\.channel_member_moderation to authenticated/i);
});

test('channel creation is atomic and public channels enter the catalog', async () => {
  const sql = await read('supabase/migrations/20261128065326_rim_iteration_184_atomic_channel_creation.sql');
  const service = await read('src/application/channel-command-service.js');
  assert.match(sql, /insert into public\.channels/i);
  assert.match(sql, /catalog_visible[\s\S]{0,180}coalesce\(p_is_public, true\)/i);
  assert.match(sql, /insert into public\.channel_members[\s\S]{0,180}'admin'/i);
  assert.match(sql, /grant execute on function public\.rim_create_channel\(text, text, text, boolean, text\) to authenticated/i);
  assert.match(service, /rpc\('rim_create_channel'/);
  assert.doesNotMatch(service.slice(service.indexOf('async create('), service.indexOf('async exclusive(')), /from\('channels'\)/);
});

test('new groups retain the optional Zladen invitation in the shared form', async () => {
  const community = await read('src/composition/community-creation-surface.js');
  assert.match(community, /id="rimCommunityAddZladen" type="checkbox" checked/);
  assert.match(community, /getPublicProfile/);
  assert.match(community, /memberUsernames\.push\(username\)/);
});

test('creation RPCs run as invokers with narrowly scoped group insert policies', async () => {
  const sql = await read('supabase/migrations/20261128065739_rim_iteration_184_invoker_create_rpc_rls.sql');
  const scope = await read('supabase/migrations/20261128065758_rim_iteration_184_creator_scoped_member_insert.sql');
  assert.match(sql, /rim_create_group_chat\(text, uuid\[\], boolean, text\) security invoker/i);
  assert.match(sql, /rim_create_channel\(text, text, text, boolean, text\) security invoker/i);
  assert.match(sql, /revoke all on function public\.create_group_chat\(text, uuid\[\]\) from public, anon, authenticated/i);
  assert.match(sql, /type = 'group'[\s\S]{0,80}created_by = auth\.uid\(\)/i);
  assert.match(scope, /user_id = auth\.uid\(\) and role = 'owner'/i);
  assert.match(scope, /user_id <> auth\.uid\(\) and role = 'member'/i);
});

test('group invite inserts require the creator to still hold owner membership', async () => {
  const sql = await read('supabase/migrations/20261128065944_rim_iteration_184_creator_member_insert_guard.sql');
  assert.match(sql, /user_id = auth\.uid\(\) and role = 'owner'/i);
  assert.match(sql, /user_id <> auth\.uid\(\)[\s\S]{0,80}role = 'member'/i);
  assert.match(sql, /owner_member\.role = 'owner'/i);
});

test('shared community creation submit is delegated from the persistent modal root', async () => {
  const community = await read('src/composition/community-creation-surface.js');
  assert.match(community, /modalRoot\?\.addEventListener\?\.\('click', onClick\)/);
  assert.match(community, /data-rim-community-submit/);
  assert.doesNotMatch(community, /data-rim-(?:group|channel)-create-submit/);
});

test('secret group creation starts in required E2E mode atomically', async () => {
  const sql = await read('supabase/migrations/20261205094512_rim_e2e_group_member_insert_guard.sql');
  const service = await read('src/application/group-command-service.js');
  const surface = await read('src/composition/community-creation-surface.js');
  assert.match(sql, /create or replace function public\.rim_create_group_chat_v2/i);
  assert.match(sql, /security definer set search_path to ''/i);
  assert.match(sql, /insert into private\.rim_e2e_activation_context/i);
  assert.match(sql, /set e2e_mode='required'/i);
  assert.match(sql, /revoke all on function public\.rim_create_group_chat_v2/i);
  assert.match(sql, /grant execute on function public\.rim_create_group_chat_v2/i);
  assert.match(sql, /p_e2e_enabled, false\) and not v_is_private/i);
  assert.match(service, /p_e2e_enabled: isSecret === true/);
  assert.match(surface, /value="secret">Секретный · E2E/);
  assert.match(await read("src/application/community-creation-service.js"), /isSecret: visibility === 'secret'/);
  assert.doesNotMatch(surface, /rimEnableE2EScope/);
});

test('secret channel creation starts in required E2E mode atomically', async () => {
  const sql = await read('supabase/migrations/20261129182110_rim_iteration_189_secret_scope_creation.sql');
  const service = await read('src/application/channel-command-service.js');
  const surface = await read('src/composition/community-creation-surface.js');
  assert.match(sql, /p_e2e_enabled boolean default false/i);
  assert.match(sql, /case when coalesce\(p_e2e_enabled, false\) then 'required'/i);
  assert.match(sql, /p_e2e_enabled, false\) and v_is_public/i);
  assert.match(service, /p_e2e_enabled: isSecret === true/);
  assert.match(surface, /value="secret">Секретный · E2E/);
  assert.match(await read("src/application/community-creation-service.js"), /isSecret: visibility === 'secret'/);
  assert.doesNotMatch(surface, /rimEnableE2EScope/);
});
