import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const css = fs.readFileSync(new URL('../assets/css/rim-channel-tweb-exact.css', import.meta.url), 'utf8');
const themeCss = fs.readFileSync(new URL('../assets/css/rim-channel-theme-overrides.css', import.meta.url), 'utf8');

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


test('every static channel UI class has a rule in the Telegram visual layer', () => {
  const sources = [
    '../src/application/channel-feed-controller.js',
    '../src/application/channel-publication-renderer.ts',
    '../src/application/channel-media-renderer.ts',
    '../src/application/channel-settings-controller.js',
    '../src/application/channel-directory-controller.js'
  ];
  const classes = new Set();
  for (const path of sources) {
    const source = fs.readFileSync(new URL(path, import.meta.url), 'utf8');
    for (const match of source.matchAll(/class=["'`]([^"'`$]+)["'`]/g)) {
      for (const name of match[1].split(/\s+/)) {
        if (/^(rim-cf|rim-cs|rim-channel|rim-tweb)/.test(name)) classes.add(name);
      }
    }
  }
  for (const name of classes) assert.ok(css.includes('.' + name) || themeCss.includes('.' + name), 'Unstyled channel class: ' + name);
});


test('channel themes follow every selectable application theme', () => {
  for (const theme of ['imperial', 'light', 'dark', 'halloween', 'new-year']) {
    assert.ok(css.includes('body[data-theme="' + theme + '"]'), 'Missing channel palette for ' + theme);
  }
});

test('channel management remains in dedicated settings and management sections', () => {
  assert.match(css, /\.rim-channel-settings \.rim-cs-tabs/);
  assert.match(css, /\.rim-channel-settings \.rim-cs-card/);
  assert.match(css, /#rimChannelFull \.rim-cf-stats-page/);
  assert.match(css, /#rimChannelFull \.rim-cf-admin-panel/);
  assert.match(css, /#rimChannelFull \.rim-cf-post-footer \{[^}]*justify-content:center!important/);
  assert.match(css, /#rimChannelFull \.rim-cf-reactions \{[^}]*justify-content:center!important/);
  assert.match(css, /#rimChannelFull \.rim-cf-tabs\s*\{[^}]*position:relative!important/);
  const controller = fs.readFileSync(new URL('../src/application/channel-feed-controller.js', import.meta.url), 'utf8');
  assert.match(controller, /active === 'stats'/);
  assert.match(controller, /managerPanelMarkup = manager && active === 'management'/);
  assert.doesNotMatch(controller, /managerPanelMarkup = manager && active === 'about'/);
});

test('channel composer is compact and section tabs are no longer pinned to the main timeline', () => {
  assert.match(css, /#rimChannelFull \.rim-cf-composer textarea\s*\{[^}]*height:42px!important/);
  assert.match(css, /#rimChannelFull \.rim-cf-tabs\s*\{[^}]*position:relative!important/);
});


test('main channel timeline keeps section navigation and admin shortcuts out of the publication feed', () => {
  const controller = fs.readFileSync(new URL('../src/application/channel-feed-controller.js', import.meta.url), 'utf8');
  assert.match(controller, /active === 'about'\) content = profileDetailsHtml/);
  assert.match(controller, /const sectionTabs = active === 'posts' \? '' : tabHtml/);
  assert.match(controller, /managerPanelMarkup = manager && active === 'management'/);
  assert.doesNotMatch(controller, /managerPanelMarkup = manager && active === 'about'/);
  assert.match(controller, /active === 'stats'/);
});

test('comments open in a separate dialog and channel analytics have a dedicated view', () => {
  for (const selector of ['.rim-cf-comments-dialog','.rim-cf-comments-window','.rim-cf-comments-dialog-body','.rim-cf-stats-chart','.rim-cf-stats-bar']) {
    assert.ok(css.includes(selector), 'Missing channel interaction surface: ' + selector);
  }
  const controller = fs.readFileSync(new URL('../src/application/channel-feed-controller.js', import.meta.url), 'utf8');
  assert.match(controller, /#renderCommentForm\(postId\)/);
  assert.match(controller, /#closeCommentsDialog\(\)/);
  assert.match(controller, /rim-cf-comments-close/);
  assert.doesNotMatch(controller, /rim-cf-comments-backdrop" type="button/);
  assert.match(controller, /active === 'stats'/);
  assert.match(controller, /data-rim-cf-action="profile" aria-label="Открыть информацию о канале"/);
  assert.doesNotMatch(controller, /data-tab="about" aria-label="Информация"/);
});

test('channel information is not overloaded with duplicate administration shortcuts', () => {
  const controller = fs.readFileSync(new URL('../src/application/channel-feed-controller.js', import.meta.url), 'utf8');
  assert.match(controller, /managerPanelMarkup = manager && active === 'management'/);
  assert.doesNotMatch(controller, /managerPanelMarkup = manager && active === 'about'/);
  assert.match(controller, /const sectionTabs = active === 'posts' \? '' : tabHtml/);
});

test('all supported account themes map to a channel palette and composer stays one line', () => {
  for (const theme of ['imperial','dark','light','halloween','halloween-imperial','new-year']) {
    assert.match(css, new RegExp('body\\[data-theme="' + theme + '"\\]'));
  }
  const controller = fs.readFileSync(new URL('../src/application/channel-feed-controller.js', import.meta.url), 'utf8');
  assert.match(controller, /rows="1"/);
  assert.match(controller, /rim-cf-composer-row/);
  assert.match(controller, /managerPanelMarkup = manager && active === 'management'/);
});


test('current channel UI does not show the end-of-feed filler or a second global create control', () => {
  const controller = fs.readFileSync(new URL('../src/application/channel-feed-controller.js', import.meta.url), 'utf8');
  assert.doesNotMatch(controller, /Вы просмотрели все загруженные публикации/);
  assert.match(controller, /#closePostPopovers/);
  assert.match(controller, /closest\?\.\('\.rim-cf-post-context, \.rim-cf-reaction-picker'\)/);
  assert.match(controller, /#onKeydown\(event\)[\s\S]*?event\.key === 'Escape'[\s\S]*?#closePostPopovers/);
  assert.match(css, /#app\.rim-channel-focus \.rim-create-fab/);
  assert.match(css, /\.rim-cf-post-context\[hidden\][\s\S]{0,100}display:none!important/);
});

test('channel composer is a bottom dock outside the scrolling post list and has a working fullscreen editor', () => {
  const controller = fs.readFileSync(new URL('../src/application/channel-feed-controller.js', import.meta.url), 'utf8');
  assert.match(controller, /<\/main>\s*\$\{composerHtml\}[\s\S]*?rim-cf-compose-dialog[\s\S]*?rim-cf-lightbox[\s\S]*?rim-cf-comments-dialog/);
  const feedStart = controller.indexOf('  #renderEnrichedFeed(state)');
  const feedEnd = controller.indexOf('  #openMediaViewer(', feedStart);
  assert.doesNotMatch(controller.slice(feedStart, feedEnd), /rim-cf-compose-dialog|rim-cf-comments-dialog/);
  assert.match(controller, /data-rim-cf-action="expand-composer"/);
  assert.match(controller, /case 'expand-composer'/);
  assert.match(controller, /case 'publish-fullscreen'/);
  assert.match(controller, /#closeComposerDialog/);
  assert.match(controller, /if \(source && draft\) source\.value = draft\.value \|\| ''/);
  assert.match(themeCss, /#rimChannelFull \.rim-cf-composer\s*\{[\s\S]*?position:relative!important/);
  assert.match(themeCss, /#rimChannelFull \.rim-cf-compose-dialog:not\(\[hidden\]\)/);
  assert.match(css, /safe-area-inset-bottom/);
});


test('channel section navigation is only visible after opening the channel profile', () => {
  const controller = fs.readFileSync(new URL('../src/application/channel-feed-controller.js', import.meta.url), 'utf8');
  assert.match(controller, /data-rim-cf-action="profile"/);
  assert.match(controller, /const sectionTabs = active === 'posts' \? '' : tabHtml/);
  assert.match(controller, /case 'profile':[\s\S]*?activeTab = 'about'/);
  assert.match(controller, /data-rim-cf-action="telegram-bridge-settings"/);
});

test('channel comments and full-screen editor use full-viewport surfaces', () => {
  assert.match(themeCss, /\.rim-cf-comments-dialog:not\(\[hidden\]\)\s*\{[\s\S]*?inset:0!important/);
  assert.match(themeCss, /\.rim-cf-comments-window\s*\{[\s\S]*?width:100%!important;height:100%!important/);
  assert.match(themeCss, /\.rim-cf-compose-window\s*\{[\s\S]*?width:100%!important;height:100%!important/);
});

test('settings, forwarding and channel reactions use active theme tokens', () => {
  assert.match(themeCss, /#modalRoot \.modal:has\(\.rim-channel-settings\)/);
  assert.match(themeCss, /#modalRoot \.modal:has\(\.rim-cf-forward-list\)/);
  assert.match(themeCss, /\.rim-cf-reaction\.active/);
  const controller = fs.readFileSync(new URL('../src/application/channel-feed-controller.js', import.meta.url), 'utf8');
  assert.match(controller, /state\.reactions = next/);
  assert.match(controller, /case 'telegram-bridge-settings'/);
});
