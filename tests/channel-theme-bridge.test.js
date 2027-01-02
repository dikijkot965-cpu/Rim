import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../assets/css/rim-channel-theme-overrides.css', import.meta.url), 'utf8');
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');

test('channel theme bridge covers every shipped RIM theme', () => {
  for (const theme of ['imperial', 'dark', 'light', 'halloween', 'halloween-imperial', 'new-year']) {
    assert.match(css, new RegExp('body\\[data-theme="' + theme + '"\\] #rimChannelFull'));
  }
});

test('theme bridge loads after the legacy channel visual stylesheet', () => {
  const legacy = html.indexOf('rim-channel-tweb-exact.css');
  const bridge = html.indexOf('rim-channel-theme-overrides.css');
  assert.ok(legacy >= 0 && bridge > legacy);
});

test('channel surfaces consume RIM palette variables and keep hidden popovers hidden', () => {
  for (const [token, pattern] of [
    ['--rim-tg-text', /--rim-tg-text:\\s*var\\(--text/],
    ['--rim-tg-panel', /--rim-tg-panel:\\s*var\\(--panel/],
    ['--rim-tg-chat-bg', /--rim-tg-chat-bg:\\s*var\\(--bg/]
  ]) {
    assert.match(css, pattern, 'missing token mapping: ' + token);
  }
  assert.match(css, /\.rim-cf-post-context\[hidden\][\s\S]*?display:none!important/);
  assert.match(css, /\.rim-cf-reaction-picker\[hidden\][\s\S]*?display:none!important/);
});

test('global create affordance stays out of channel focus mode', () => {
  assert.match(css, /#app\.rim-channel-focus \.rim-create-fab/);
  assert.match(css, /#app\.rim-channel-focus \.rim-create-handle/);
});
