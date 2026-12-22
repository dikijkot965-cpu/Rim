import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const css = await readFile(new URL('../assets/css/rim-channel-telegram.css', import.meta.url), 'utf8');
const index = await readFile(new URL('../index.html', import.meta.url), 'utf8');

test('channel design stylesheet is loaded with a fresh cache key', () => {
  assert.match(index, /rim-channel-telegram\\.css\\?v=20261222-channel-design-v2/);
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
  assert.match(css, /env\\(safe-area-inset-top\\)/);
  assert.match(css, /env\\(safe-area-inset-bottom\\)/);
  assert.match(css, /@media\\(max-width:600px\\)/);
  assert.match(css, /:focus-visible/);
  assert.match(css, /prefers-reduced-motion:reduce/);
});
