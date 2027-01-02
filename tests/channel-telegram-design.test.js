import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const css = await readFile(new URL('../assets/css/rim-channel-telegram.css', import.meta.url), 'utf8');
const themeCss = await readFile(new URL('../assets/css/rim-channel-theme-overrides.css', import.meta.url), 'utf8');
const index = await readFile(new URL('../index.html', import.meta.url), 'utf8');

test('channel design stylesheet is loaded with a fresh cache key', () => {
  assert.ok(index.includes('rim-channel-telegram.css?v=20261224-channel-telegram-v2'));
});

test('channel visual system defines the complete feed hierarchy', () => {
  for (const selector of [
    '#rimChannelFull .rim-cf-head',
    '#rimChannelFull .rim-cf-hero',
    '#rimChannelFull .rim-cf-tabs',
    '#rimChannelFull .rim-cf-post',
    '#rimChannelFull .rim-cf-post-context',
    '#rimChannelFull .rim-cf-reaction-picker',
    '#rimChannelFull .rim-cf-comments',
    '#rimChannelFull .rim-cf-media-grid',
    '#rimChannelFull .rim-cf-lightbox',
    '#rimChannelFull .rim-cf-admin-panel',
    '#rimChannelFull .rim-cf-composer'
  ]) assert.ok(css.includes(selector), 'Missing channel UI styling: ' + selector);
});

test('mobile, safe-area, keyboard focus and reduced-motion behavior are covered', () => {
  for (const rule of [
    'env(safe-area-inset-top)',
    'env(safe-area-inset-bottom)',
    '@media(max-width:600px)',
    ':focus-visible',
    'prefers-reduced-motion:reduce'
  ]) assert.ok(css.includes(rule), 'Missing responsive/accessibility rule: ' + rule);
});


test('channel settings navigation has Telegram-style horizontal tabs and an accessible close control', async () => {
  const { readFile } = await import('node:fs/promises');
  const [css, source] = await Promise.all([
    readFile(new URL('../assets/css/rim-channel-telegram.css', import.meta.url), 'utf8'),
    readFile(new URL('../src/application/channel-settings-renderer.ts', import.meta.url), 'utf8')
  ]);
  assert.match(source, /<nav class="rim-cs-tabs" role="tablist" aria-label="Разделы настроек канала">/);
  assert.match(source, /data-rim-cs-tab="general"/);
  assert.match(source, /class="rim-cs-close"[^>]*aria-label="Закрыть настройки канала"/);
  for (const selector of ['.rim-cs-tabs{', '.rim-cs-tabs button.is-active', '.rim-cs-close:focus-visible']) {
    assert.ok(css.includes(selector), 'missing channel settings navigation style: ' + selector);
  }
  assert.match(css, /overflow-x:auto/);
  assert.match(css, /scroll-snap-type:x proximity/);
  assert.match(css, /prefers-reduced-motion:reduce/);
});


test('channel feed uses the compact Telegram conversation hierarchy rather than a duplicated profile hero', async () => {
  const source = await readFile(new URL('../src/application/channel-feed-controller.js', import.meta.url), 'utf8');
  assert.ok(source.includes("else if (active === 'about') content ="));
  assert.ok(source.includes('data-active-tab="${active}"'));
  assert.ok(source.includes('${managerPanel}'));
  assert.ok(source.includes("const sectionTabs = active === 'posts' ? '' : tabHtml"));
  assert.ok(source.includes('return `<div class="rim-cf-feed-content bubbles-inner is-broadcast">${searchBar}${sectionTabs}'));
  assert.doesNotMatch(source.slice(source.indexOf('  #renderEnrichedFeed(state)'), source.indexOf('  #renderCommentRows')), /return `<section class="rim-cf-hero"/);
});

test('Telegram conversation parity layer covers message metadata, multi-media, reactions and narrow viewports', () => {
  for (const selector of [
    '#rimChannelFull .rim-cf-post-topline',
    '#rimChannelFull .rim-cf-post-meta',
    '#rimChannelFull .rim-cf-post-media[data-media-count="1"]',
    '#rimChannelFull .rim-cf-post-footer',
    '#rimChannelFull .rim-cf-date-separator'
  ]) assert.ok(css.includes(selector), 'Missing Telegram conversation parity rule: ' + selector);
  assert.match(css, /grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/);
  assert.match(css, /max-width:600px/);
});


test('channel post composer follows the message history and Telegram album layouts are responsive', async () => {
  const source = await readFile(new URL('../src/application/channel-feed-controller.js', import.meta.url), 'utf8');
  const postsLine = source.split('\n').find(line => line.includes("if (active === 'posts') content ="));
  assert.ok(postsLine);
  assert.ok(postsLine.includes('rim-cf-post-list'));
  assert.ok(!postsLine.includes('${composerHtml}'));
  assert.match(source, /<\/main>\s*\$\{composerHtml\}/);
  assert.ok(postsLine.indexOf('${pinnedHtml}') < postsLine.indexOf('rim-cf-post-list'));
  assert.match(themeCss, /#rimChannelFull \.rim-cf-composer\s*\{[\s\S]*?position:relative!important/);
  assert.match(css, /data-media-count="3"\]\s*\{/);
  assert.match(css, /grid-row:span 2/);
});


test('all secondary channel surfaces have scoped Telegram-style presentation rules', () => {
  for (const selector of [
    '#rimChannelFull .rim-cf-admin-metrics',
    '#rimChannelFull .rim-cf-comment-body',
    '#rimChannelFull .rim-cf-comment-reply-preview',
    '#rimChannelFull .rim-cf-emoji-categories',
    '#rimChannelFull .rim-cf-forward-list',
    '#rimChannelFull .rim-cf-link-row',
    '#rimChannelFull .rim-cf-media-hint',
    '#rimChannelFull .rim-cf-wide-action'
  ]) assert.ok(css.includes(selector), 'Missing secondary channel style: ' + selector);
  assert.match(css, /\.rim-cf-media-input\{/);
  assert.match(css, /aria-pressed="true"/);
});


test('channel surfaces inherit the active RIM theme and provide Telegram-like light and dark palettes', () => {
  assert.match(css, /--rim-cf-bg:var\(--bg/);
  assert.match(css, /body\[data-theme="dark"\] #rimChannelFull/);
  assert.match(css, /body\[data-theme="light"\] #rimChannelFull/);
  assert.match(css, /--rim-cf-accent:#3390ec/);
  assert.match(css, /body\[data-theme="light"\] \.rim-channel-settings/);
});


test('channel management settings inherit the active RIM palette across profile, tabs, cards and controls', () => {
  for (const selector of [
    '.rim-channel-settings .rim-cs-header',
    '.rim-channel-settings .rim-cs-tabs',
    '.rim-channel-settings .rim-cs-profile',
    '.rim-channel-settings .rim-cs-card',
    '.rim-channel-settings input.field'
  ]) assert.ok(css.includes(selector), 'Missing theme-aware settings rule: ' + selector);
  assert.match(css, /background:var\(--panel\)!important/);
  assert.match(css, /background:var\(--bg\)!important/);
});


test('profile tabs are hidden on the timeline and accessible from the channel identity', async () => {
  const source = await readFile(new URL('../src/application/channel-feed-controller.js', import.meta.url), 'utf8');
  assert.match(source, /data-rim-cf-action="profile"/);
  assert.match(source, /const sectionTabs = active === 'posts' \? '' : tabHtml/);
  assert.match(source, /case 'profile':[\s\S]*?activeTab = 'about'/);
  assert.doesNotMatch(source, /data-tab="about" aria-label="Информация"/);
});

test('fullscreen editor, comments and settings layouts reserve the mobile safe area', () => {
  for (const selector of [
    '#rimChannelFull .rim-cf-compose-dialog:not([hidden])',
    '#rimChannelFull .rim-cf-compose-window',
    '#rimChannelFull .rim-cf-comments-dialog:not([hidden])',
    '#rimChannelFull .rim-cf-comments-window'
  ]) assert.ok(themeCss.includes(selector), 'Missing full-screen channel surface: ' + selector);
  assert.match(themeCss, /#modalRoot \.modal:has\(\.rim-channel-settings\)/);
  assert.match(themeCss, /padding:10px 14px max\(10px,env\(safe-area-inset-bottom\)\)/);
});
