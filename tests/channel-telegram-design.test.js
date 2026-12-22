import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const css = await readFile(new URL('../assets/css/rim-channel-telegram.css', import.meta.url), 'utf8');
const index = await readFile(new URL('../index.html', import.meta.url), 'utf8');

test('channel design stylesheet is loaded with a fresh cache key', () => {
  assert.ok(index.includes('rim-channel-telegram.css?v=20261222-channel-design-v2'));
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
    readFile(new URL('../src/application/channel-settings-controller.js', import.meta.url), 'utf8')
  ]);
  assert.match(source, /<nav class="rim-cs-tabs" aria-label="Разделы настроек канала">/);
  assert.match(source, /data-rim-cs-tab="general"/);
  assert.match(source, /class="rim-cs-close"[^>]*aria-label="Закрыть настройки канала"/);
  for (const selector of ['.rim-cs-tabs{', '.rim-cs-tabs button.is-active', '.rim-cs-close:focus-visible']) {
    assert.ok(css.includes(selector), 'missing channel settings navigation style: ' + selector);
  }
  assert.match(css, /overflow-x:auto/);
  assert.match(css, /scroll-snap-type:x proximity/);
  assert.match(css, /prefers-reduced-motion:reduce/);
});
