import test from 'node:test';
import assert from 'node:assert/strict';
import { renderChannelSettingsShell } from '../src/application/channel-settings-controller.js';

test('Telegram-style channel settings expose supported channel controls', () => {
  const html = renderChannelSettingsShell({
    id: 'channel-1',
    title: 'RIM Новости',
    description: 'Официальный канал',
    username: 'rim_news',
    is_public: true
  }, { canManageRoles: true });
  for (const id of ['rimChTitle', 'rimChDesc', 'rimChUsername', 'rimChPublic', 'rimChGroup', 'rimChannelAvatarFile']) {
    assert.match(html, new RegExp('id="' + id + '"'));
  }
  assert.match(html, /data-rim-cs-action="save"/);
  assert.match(html, /data-rim-cs-action="create-invite"/);
  assert.match(html, /data-rim-cs-action="set-role"/);
  assert.match(html, /rimChannelSettingsMembers/);
  assert.match(html, /rimChannelSettingsModeration/);
});

test('channel role selector uses the deployed member-role values', () => {
  const html = renderChannelSettingsShell({ id: 'channel-1', title: 'RIM', is_public: true }, { canManageRoles: true });
  assert.match(html, /value="admin"/);
  assert.match(html, /value="moderator"/);
  assert.match(html, /value="subscriber"/);
  assert.doesNotMatch(html, /value="editor"/);
  assert.doesNotMatch(html, /value="member"/);
});


test('Telegram-style channel feed includes channel search and delegated filtering', async () => {
  const { readFile } = await import('node:fs/promises');
  const source = await readFile(new URL('../src/application/channel-feed-controller.js', import.meta.url), 'utf8');
  assert.match(source, /data-rim-cf-action="search-toggle"/);
  assert.match(source, /id="rimChannelFeedSearch"/);
  assert.match(source, /#searchFeedPosts\(input\.value\)/);
  assert.match(source, /#filterFeedPosts\(term\)/);
  assert.match(source, /addEventListener\?\.\('input', this\.inputHandler\)/);
  assert.match(source, /rim-cf-search-results/);
});

test('channel feed preserves Telegram-style navigation and moderation surfaces', async () => {
  const { readFile } = await import('node:fs/promises');
  const source = await readFile(new URL('../src/application/channel-feed-controller.js', import.meta.url), 'utf8');
  const { getChannelTabs, renderChannelTabs } = await import('../src/application/channel-tab-policy.js');
  const managerLabels = getChannelTabs({ manager: true }).map(tab => tab.label);
  for (const token of ['Публикации', 'Медиа', 'Ссылки', 'О канале', 'Подписчики', 'Администраторы', 'Заявки', 'Отложенные']) {
    assert.ok(managerLabels.includes(token), 'missing channel section: ' + token);
  }
  const markup = renderChannelTabs({ manager: true });
  assert.match(markup, /role="tablist"/);
  assert.match(markup, /aria-selected=/);
  for (const action of ['pin', 'edit-post', 'delete-post', 'comments', 'review-request', 'publish-scheduled']) {
    assert.ok(source.includes("case '" + action + "'"), 'missing feed action: ' + action);
  }
});


test('Telegram channel stylesheet exposes responsive search and management layouts', async () => {
  const { readFile } = await import('node:fs/promises');
  const css = await readFile(new URL('../assets/css/rim-channel-telegram.css', import.meta.url), 'utf8');
  for (const selector of ['.rim-cf-searchbar', '.rim-cf-admin-grid', '.rim-cf-member-row', '.rim-cf-poll-option', '.rim-cf-scheduled-row']) {
    assert.ok(css.includes(selector), 'missing channel UI style: ' + selector);
  }
  assert.match(css, /@media\(max-width:600px\)/);
});


test('legacy invite extension does not duplicate canonical role controls', async () => {
  const { readFile } = await import('node:fs/promises');
  const source = await readFile(new URL('../assets/js/legacy/19-rim-update-channels.js', import.meta.url), 'utf8');
  assert.match(source, /rimChannelLegacyInvites/);
  assert.match(source, /data-rim-cs-action="revoke-invite"/);
  assert.doesNotMatch(source, /id="rimChannelRoleUsername"/);
  assert.doesNotMatch(source, /id="rimChannelRoleSelect"/);
  assert.doesNotMatch(source, /value="moderator"/);
});


test('legacy settings fallback reads the selected visibility radio and supports 32-character handles', async () => {
  const { readFile } = await import('node:fs/promises');
  const source = await readFile(new URL('../assets/js/legacy/17-rim-stability-channel-management.js', import.meta.url), 'utf8');
  assert.match(source, /input\[name="rimChPublic"\]:checked/);
  assert.match(source, /\{3,32\}/);
  assert.doesNotMatch(source, /\$\('rimChPublic'\)\?\.value==='true'/);
  assert.doesNotMatch(source, /\{3,24\}/);
});


test('legacy settings compatibility does not append duplicate role or invite-creation controls', async () => {
  const { readFile } = await import('node:fs/promises');
  const source = await readFile(new URL('../assets/js/legacy/19-rim-update-channels.js', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /id="rimChannelRoleUsername"/);
  assert.doesNotMatch(source, /id="rimChannelRoleSelect"/);
  assert.doesNotMatch(source, /data-rim-cs-action="create-invite"/);
  assert.match(source, /__RIM_CHANNEL_SETTINGS_OWNED/);
});


test('channel feed grants management only to owners and deployed admin role', async () => {
  const { readFile } = await import('node:fs/promises');
  const source = await readFile(new URL('../src/application/channel-feed-controller.js', import.meta.url), 'utf8');
  assert.match(source, /const manager = isOwner \|\| role === 'admin';/);
  assert.doesNotMatch(source, /\['admin', 'moderator'\]\.includes\(role\)/);
  assert.match(source, /full\.style\.position = full\.style\.position \|\| 'fixed'/);
});


test('channel settings render the current channel avatar safely and keep a fallback', () => {
  const withAvatar = renderChannelSettingsShell({ id: 'channel-1', title: 'RIM', avatar_url: 'https://cdn.example.test/channel.png?x=1&y=2' });
  assert.match(withAvatar, /<img src="https:\/\/cdn\.example\.test\/channel\.png\?x=1&amp;y=2" alt="Аватар канала"/);
  assert.match(withAvatar, /referrerpolicy="no-referrer"/);
  const withoutAvatar = renderChannelSettingsShell({ id: 'channel-2', title: 'RIM' });
  assert.match(withoutAvatar, /<span aria-hidden="true">⚜<\/span>/);
});

test('channel settings avatar is responsive and cropped without stretching', async () => {
  const { readFile } = await import('node:fs/promises');
  const css = await readFile(new URL('../assets/css/rim-channel-telegram.css', import.meta.url), 'utf8');
  assert.match(css, /\.rim-cs-avatar img\s*\{/);
  assert.match(css, /object-fit:\s*cover/);
});


test('Telegram channel identity hero shows the channel avatar, title and subscriber count', async () => {
  const { readFile } = await import('node:fs/promises');
  const css = await readFile(new URL('../assets/css/rim-channel-telegram.css', import.meta.url), 'utf8');
  assert.match(css, /\.rim-cf-hero-main \.rim-cf-hero-avatar\{display:grid!important/);
  assert.match(css, /\.rim-cf-hero-title\{display:block!important/);
  assert.match(css, /\.rim-cf-hero-count\{display:grid!important/);
  assert.match(css, /grid-template-columns:52px minmax\(0,1fr\)/);
});

test('Telegram channel feed has distinct publication, pinned and empty states', async () => {
  const { readFile } = await import('node:fs/promises');
  const css = await readFile(new URL('../assets/css/rim-channel-telegram.css', import.meta.url), 'utf8');
  for (const selector of ['.rim-cf-post{', '.rim-cf-pinned-list{', '.rim-cf-empty{', '.rim-cf-tab.active:after']) {
    assert.ok(css.includes(selector), 'missing visual state: ' + selector);
  }
  assert.match(css, /overflow-wrap:anywhere/);
  assert.match(css, /@media\(max-width:420px\)/);
});

test('Telegram channel settings distinguish selected visibility and security states', async () => {
  const { readFile } = await import('node:fs/promises');
  const css = await readFile(new URL('../assets/css/rim-channel-telegram.css', import.meta.url), 'utf8');
  assert.match(css, /\.rim-cs-choice:has\(input:checked\)/);
  assert.match(css, /\.rim-cs-security-card/);
  assert.match(css, /\.rim-cs-footer\{box-shadow/);
});


test('sticky channel tabs account for the mobile safe-area header height', async () => {
  const { readFile } = await import('node:fs/promises');
  const css = await readFile(new URL('../assets/css/rim-channel-telegram.css', import.meta.url), 'utf8');
  assert.ok(css.includes('--rim-cf-head-height:62px'));
  assert.ok(css.includes('top:var(--rim-cf-head-height)!important'));
  assert.ok(css.includes('calc(58px + env(safe-area-inset-top))'));
});


test('channel owner settings expose the Telegram-to-RIM bridge controls', () => {
  const html = renderChannelSettingsShell({ id: 'channel-1', title: 'RIM', is_public: true }, { canManageTelegramBridge: true });
  assert.match(html, /rimTelegramBridgeSource/);
  assert.match(html, /telegram-bridge-create/);
  assert.match(html, /Синхронизация с Telegram/);
  assert.match(html, /RIM ↔ Telegram/);
  assert.match(html, /RIM → Telegram/);
});

test('channel settings controller wires Telegram bridge create, toggle and delete actions', async () => {
  const { readFile } = await import('node:fs/promises');
  const source = await readFile(new URL('../src/application/channel-settings-controller.js', import.meta.url), 'utf8');
  for (const action of ['telegram-bridge-create', 'telegram-bridge-toggle', 'telegram-bridge-direction', 'telegram-bridge-delete']) assert.ok(source.includes(action));
  assert.match(source, /functions\?\.invoke/);
});

test('Telegram bridge UI accepts t.me links and explains transport errors', async () => {
  const { readFile } = await import('node:fs/promises');
  const controller = await readFile(new URL('../src/application/channel-settings-controller.js', import.meta.url), 'utf8');
  assert.ok(controller.includes('t\\.me'));
  assert.match(controller, /error\.context\.clone/);
  assert.match(controller, /Не удалось связаться с Telegram Bridge/);
  assert.match(controller, /telegram_webhook_rate_limited/);
});

test('channel comment swipe preserves vertical scrolling and exposes reply feedback', async () => {
  const { readFile } = await import('node:fs/promises');
  const css = await readFile(new URL('../assets/css/rim-channel-telegram.css', import.meta.url), 'utf8');
  assert.match(css, /\.rim-cf-comment\{touch-action:pan-y\}/);
  assert.match(css, /\.rim-cf-comment-reply-target\{/);
});
