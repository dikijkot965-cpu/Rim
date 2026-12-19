import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('UI finish stylesheet is loaded after feature styles', async () => {
  const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');
  const feature = html.indexOf('rim-seasonal-ui.css');
  const finish = html.indexOf('rim-ui-finish.css');
  assert.ok(feature >= 0, 'seasonal UI stylesheet is present');
  assert.ok(finish > feature, 'finish layer loads after feature styles');
});

test('UI finish stylesheet protects mobile viewport, modal and keyboard navigation', async () => {
  const css = await readFile(new URL('../assets/css/rim-ui-finish.css', import.meta.url), 'utf8');
  for (const token of [
    ':focus-visible',
    'env(safe-area-inset-top)',
    '100dvh',
    'prefers-reduced-motion: reduce',
    '.rim-channel-settings',
    '.rim-settings-footer'
  ]) {
    assert.ok(css.includes(token), 'missing UI contract: ' + token);
  }
});


test('chat header exposes the disabled call placeholder before the overflow menu', async () => {
  const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');
  const call = html.indexOf('id="rimChatCallPlaceholder"');
  const more = html.indexOf('id="rimChatMoreBtn"');
  assert.ok(call >= 0, 'call placeholder exists');
  assert.ok(more > call, 'overflow menu stays to the right of the call placeholder');
  assert.match(html.slice(call, call + 320), /disabled/);
  assert.match(html.slice(call, call + 320), /aria-label="Звонки пока недоступны"/);
});


test('primary navigation is exposed as a labelled landmark with a current page', async () => {
  const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');
  assert.match(html, /<nav class="tabbar" aria-label="Основная навигация">/);
  assert.match(html, /id="tabChats" aria-current="page"/);
});


test('public profile is a full-viewport page on mobile and desktop, not a compact modal', async () => {
  const css = await readFile(new URL('../assets/css/rim-ui-finish.css', import.meta.url), 'utf8');
  assert.match(css, /\.modal-backdrop:has\(\.rim-public-profile\)[\s\S]*?padding:\s*0/);
  assert.match(css, /\.modal:has\(\.rim-public-profile\)[\s\S]*?width:\s*100%[\s\S]*?height:\s*100dvh[\s\S]*?max-height:\s*100dvh/);
  assert.match(css, /#modalRoot \.rim-public-profile\s*\{[\s\S]*?height:\s*100%[\s\S]*?max-height:\s*100%/);
});
