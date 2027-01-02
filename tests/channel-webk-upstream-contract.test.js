import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = path => fs.readFileSync(new URL(path, import.meta.url), 'utf8');
const html = read('../index.html');
const upstreamCss = read('../assets/css/vendor/telegram-web-k-channel.css');
const channel = read('../src/application/channel-feed-controller.js');
const publications = read('../src/application/channel-publication-renderer.ts');
const license = read('../LICENSE');
const notice = read('../third_party/NOTICE.md');

test('RIM channel loads the pinned Telegram Web K upstream stylesheet before RIM theme bridging', () => {
  const upstream = html.indexOf('telegram-web-k-channel.css?v=9d427e76-20270102');
  const theme = html.indexOf('rim-channel-theme-overrides.css?v=20270102-webk-port-1');
  assert.ok(upstream > html.indexOf('rim-channel-tweb-exact.css'));
  assert.ok(theme > upstream);
  assert.match(upstreamCss, /Telegram Web K upstream compiled stylesheet/);
  assert.match(upstreamCss, /@scope \(#rimChannelFull\)/);
  assert.ok(upstreamCss.includes('#rimChannelFull{'));
});

test('the upstream Web K chat, topbar, composer, bubble and reaction rules are present', () => {
  for (const selector of [
    '.chat{', '.topbar{', '.chat-info-container{', '.chat-utils{',
    '.chat-input-main{', '.chat-input-wrapper{', '.bubbles{',
    '.bubbles-inner', '.bubble{', '.bubble-content-wrapper',
    '.bubble-content', '.reaction', '.btn-menu'
  ]) assert.ok(upstreamCss.includes(selector), 'Missing upstream selector: ' + selector);
});

test('RIM channel markup uses the corresponding Web K component structure', () => {
  for (const selector of [
    "full.className = 'chat tabs-tab active'",
    'sidebar-header topbar', 'chat-info-container', 'chat-info',
    'person-avatar', 'user-title', 'chat-utils',
    'chat-input chat-input-main', 'chat-input-wrapper',
    'input-message-input', 'rim-cf-scroll bubbles bubbles-scrollable',
    'bubbles-inner is-broadcast'
  ]) assert.ok(channel.includes(selector), 'Missing Web K topbar/composer class: ' + selector);
  for (const selector of [
    'rim-cf-post bubble', 'bubble-content-wrapper',
    'bubble-content', 'rim-cf-post-footer reactions-block',
    'rim-cf-reactions reactions', 'rim-cf-reaction reaction'
  ]) assert.ok(publications.includes(selector), 'Missing Web K publication class: ' + selector);
});

test('upstream GPL-3.0 source and the pinned stylesheet are recorded in the repository notices', () => {
  assert.match(license, /GNU GENERAL PUBLIC LICENSE/);
  assert.match(notice, /TelegramOrg\/Telegram-web-k/);
  assert.match(notice, /9d427e76a688569596e495ab43873bf05513c45e/);
  assert.match(notice, /GPL-3\.0-only/);
});
