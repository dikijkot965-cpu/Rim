import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const css = fs.readFileSync(new URL('../assets/css/rim-channel-tweb-exact.css', import.meta.url), 'utf8');

test('Telegram Web K channel visual layer is loaded after legacy and seasonal styles', () => {
  const legacy = html.indexOf('rim-channel-telegram.css');
  const seasonal = html.indexOf('rim-new-year-festival.css');
  const exact = html.indexOf('rim-channel-tweb-exact.css');
  assert.ok(legacy >= 0 && seasonal > legacy && exact > seasonal);
});

test('channel chat uses Telegram message, topbar, wallpaper and media geometry tokens', () => {
  for (const selector of [
    '#rimChannelFull .rim-cf-head',
    '#rimChannelFull .rim-cf-scroll',
    '#rimChannelFull .rim-cf-date-separator',
    '#rimChannelFull .rim-cf-post',
    '#rimChannelFull .rim-cf-post-media',
    '#rimChannelFull .rim-cf-post-image',
    'data-media-count="3"',
    '.rim-cf-media-item.is-sticker',
    '.rim-cf-post-video.is-round',
    '#rimChannelFull .rim-cf-reaction',
    '#rimChannelFull .rim-cf-lightbox'
  ]) assert.ok(css.includes(selector), 'Missing visual contract: ' + selector);
  assert.match(css, /--rim-tg-blue:\s*#3390ec/);
  assert.match(css, /--rim-tg-bubble:\s*#ffffff/);
  assert.match(css, /body\[data-theme="dark"\]/);
});

test('channel directory and settings are covered by the same Telegram visual system', () => {
  for (const selector of [
    '.rim-channel-card',
    '.rim-channel-avatar',
    '.rim-channel-category-filter',
    '.rim-channel-settings .rim-cs-header',
    '.rim-channel-settings .rim-cs-tabs',
    '.rim-channel-settings .rim-cs-profile',
    '.rim-channel-settings .rim-cs-card',
    '.rim-channel-settings .rim-cs-footer',
    '.rim-channel-settings .rim-cs-member-list',
    '.rim-channel-settings .rim-cs-member-search',
    '.rim-channel-settings .rim-cs-security-row',
    '#rimChannelFull .rim-cf-comment-body',
    '#modalRoot .rim-cf-forward-list',
    '.rim-tweb-channel-create .rim-tweb-create-avatar',
    '.rim-tweb-channel-create footer .primary-btn'
  ]) assert.ok(css.includes(selector), 'Missing visual contract: ' + selector);
});

test('channel visual overrides remain scoped and do not restyle unrelated chats', () => {
  assert.doesNotMatch(css, /(^|\n)\s*\.message\s*\{/);
  assert.doesNotMatch(css, /(^|\n)\s*\.chat-head\s*\{/);
  assert.doesNotMatch(css, /(^|\n)\s*\.chat-window\s*\{/);
});
