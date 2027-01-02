import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = path => fs.readFileSync(new URL(path, import.meta.url), 'utf8');
const html = read('../index.html');
const css = read('../assets/css/rim-channel-tweb-exact.css');
const upstreamCss = read('../assets/css/vendor/telegram-web-k-channel.css');
const themeCss = read('../assets/css/rim-channel-theme-overrides.css');
const controller = read('../src/application/channel-feed-controller.js');
const publications = read('../src/application/channel-publication-renderer.ts');
const media = read('../src/application/channel-media-renderer.ts');

test('pinned Telegram Web K stylesheet is loaded between the RIM compatibility layer and theme bridge', () => {
  const legacy = html.indexOf('rim-channel-telegram.css');
  const seasonal = html.indexOf('rim-new-year-festival.css');
  const exact = html.indexOf('rim-channel-tweb-exact.css');
  const upstream = html.indexOf('telegram-web-k-channel.css?v=9d427e76-20270102');
  const theme = html.indexOf('rim-channel-theme-overrides.css?v=20270102-webk-port-1');
  assert.ok(legacy >= 0 && seasonal > legacy && exact > seasonal && upstream > exact && theme > upstream);
  assert.match(upstreamCss, /Telegram Web K upstream compiled stylesheet/);
  assert.match(upstreamCss, /9d427e76a688569596e495ab43873bf05513c45e/);
  assert.match(upstreamCss, /@scope \(#rimChannelFull\)/);
});

test('the actual upstream Web K chat, topbar, bubbles, composer, reaction and menu rules own the main channel surface', () => {
  for (const selector of [
    '.chat{', '.topbar{', '.chat-info-container{', '.chat-info{', '.chat-utils{',
    '.bubbles{', '.bubbles-scrollable', '.bubbles-inner', '.bubble{',
    '.bubble-content-wrapper', '.bubble-content', '.chat-input-main{',
    '.chat-input-wrapper{', '.input-message-input', '.reaction', '.btn-menu'
  ]) assert.ok(upstreamCss.includes(selector), 'Missing upstream Web K selector: ' + selector);
  assert.ok(upstreamCss.includes('#rimChannelFull{'));
  assert.match(themeCss, /#rimChannelFull\.chat\s*\{[\s\S]*?--chat-input-height:56px/);
  assert.match(themeCss, /--surface-color:var\(--rim-tg-panel/);
});

test('RIM channel markup follows the upstream topbar, scroll, bubble and composer structure', () => {
  for (const selector of [
    "full.className = 'chat tabs-tab active'",
    'sidebar-header topbar', 'chat-info-container', 'person-avatar',
    'chat-info', 'user-title', 'chat-utils',
    'rim-cf-scroll bubbles bubbles-scrollable',
    'rim-cf-feed-content bubbles-inner is-broadcast',
    'chat-input chat-input-main', 'chat-input-container',
    'rows-wrapper-wrapper', 'chat-input-wrapper rows-wrapper',
    'input-message-input'
  ]) assert.ok(controller.includes(selector), 'Missing Web K topbar/composer structure: ' + selector);
  for (const selector of [
    'rim-cf-post bubble', 'bubble-content-wrapper', 'bubble-content',
    'rim-cf-post-footer reactions-block', 'rim-cf-reactions reactions',
    'rim-cf-reaction reaction', 'rim-cf-post-context btn-menu',
    'rim-cf-post-menu btn-icon', 'btn-menu-item'
  ]) assert.ok(publications.includes(selector), 'Missing Web K bubble/menu mapping: ' + selector);
  for (const selector of ['media-container', 'media-photo', 'media-video', 'class="audio"', 'document']) {
    assert.ok(media.includes(selector), 'Missing Web K media mapping: ' + selector);
  }
});

test('the Web K stylesheet is scoped to the channel and cannot restyle unrelated RIM screens', () => {
  assert.match(upstreamCss, /@scope \(#rimChannelFull\)/);
  assert.match(upstreamCss, /:root|#rimChannelFull\{/);
  assert.doesNotMatch(css, /(^|\n)\s*\.message\s*\{/);
  assert.doesNotMatch(css, /(^|\n)\s*\.chat-head\s*\{/);
  assert.doesNotMatch(css, /(^|\n)\s*\.chat-window\s*\{/);
});

test('RIM-specific administration, directory, analytics and secondary surfaces remain implemented', () => {
  for (const selector of [
    '.rim-cf-searchbar', '.rim-cf-info-card', '.rim-cf-admin-panel',
    '.rim-cf-stats-page', '.rim-cf-stats-chart', '.rim-cf-lightbox',
    '.rim-cf-media-grid', '.rim-cf-emoji-categories',
    '.rim-channel-settings .rim-cs-tabs', '.rim-channel-settings .rim-cs-footer'
  ]) assert.ok(css.includes(selector) || themeCss.includes(selector), 'Missing RIM secondary surface: ' + selector);
  assert.match(themeCss, /#modalRoot \.modal:has\(\.rim-cf-forward-list\)/);
  assert.match(themeCss, /#rimChannelFull \.rim-cf-comments-window/);
  assert.match(themeCss, /#rimChannelFull \.rim-cf-compose-window/);
});

test('all selectable RIM themes feed their palette into the upstream Web K variables', () => {
  for (const theme of ['imperial','light','dark','halloween','halloween-imperial','new-year']) {
    assert.ok(css.includes('body[data-theme="' + theme + '"]'), 'Missing channel palette for ' + theme);
  }
  assert.match(themeCss, /--primary-color:var\(--rim-tg-blue/);
  assert.match(themeCss, /--primary-text-color:var\(--rim-tg-text/);
  assert.match(themeCss, /--surface-color:var\(--rim-tg-panel/);
});

test('manager analytics and section navigation remain outside the publication timeline', () => {
  assert.match(css, /#rimChannelFull \.rim-cf-stats-page/);
  assert.match(css, /#rimChannelFull \.rim-cf-admin-panel/);
  assert.match(css, /#rimChannelFull \.rim-cf-tabs\s*\{/);
  assert.match(controller, /active === 'stats'/);
  assert.match(controller, /managerPanelMarkup = manager && active === 'management'/);
  assert.doesNotMatch(controller, /managerPanelMarkup = manager && active === 'about'/);
  assert.match(controller, /const sectionTabs = active === 'posts' \? '' : tabHtml/);
});

test('comments and fullscreen writing use full-viewport surfaces with safe-area handling', () => {
  assert.match(themeCss, /\.rim-cf-comments-dialog:not\(\[hidden\]\)\s*\{[\s\S]*?inset:0!important/);
  assert.match(themeCss, /\.rim-cf-comments-window\s*\{[\s\S]*?width:100%!important;height:100dvh!important/);
  assert.match(themeCss, /\.rim-cf-compose-dialog:not\(\[hidden\]\)/);
  assert.match(themeCss, /\.rim-cf-compose-window\s*\{/);
  assert.match(themeCss, /safe-area-inset-bottom/);
  assert.match(controller, /class="rim-cf-comments-window sidebar"/);
  assert.match(controller, /class="rim-cf-comments-dialog-body sidebar-content"/);
});

test('channel actions, Telegram bridge entry point and popover visibility semantics remain wired', () => {
  assert.match(controller, /data-rim-cf-action="profile"/);
  assert.match(controller, /data-rim-cf-action="telegram-bridge-settings"/);
  assert.match(controller, /#closePostPopovers/);
  assert.match(controller, /closest\?\.\('\.rim-cf-post-context, \.rim-cf-reaction-picker'\)/);
  assert.match(css, /\.rim-cf-post-context\[hidden\][\s\S]{0,100}display:none!important/);
  assert.match(controller, /data-rim-cf-action="expand-composer"/);
  assert.match(controller, /case 'publish-fullscreen'/);
});
