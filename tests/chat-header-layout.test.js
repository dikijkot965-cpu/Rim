import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const css = readFileSync(new URL('../assets/css/rim-seasonal-ui.css', import.meta.url), 'utf8');

test('chat header groups ordinary actions left and keeps overflow as the final right action', () => {
  const leftStart = html.indexOf('id="rimChatHeadActionsLeft"');
  const moreStart = html.indexOf('id="rimChatMoreBtn"');
  assert.ok(leftStart > 0, 'left action rail exists');
  assert.ok(moreStart > leftStart, 'overflow menu follows the left action rail');
  const leftRail = html.slice(leftStart, html.indexOf('</div>', leftStart));
  assert.match(leftRail, /rimSearchInConversation/);
  assert.match(leftRail, /openChatInfo/);
  assert.doesNotMatch(leftRail, /rimChatMoreBtn/);
  assert.match(css, /\.chat-head-actions-right\s*\{[^}]*border-left/);
  assert.match(css, /\.chat-head-info\s*\{[^}]*min-width:0/);
});

test('New Year theme includes visible holiday identity and app-wide snowfall', () => {
  assert.match(css, /body\[data-theme="new-year"\] \.topbar::before/);
  assert.match(css, /body\[data-theme="new-year"\] \.brand-title::before\{content:"🎄/);
  assert.match(css, /body\[data-theme="new-year"\] #app::before/);
  assert.match(css, /rimSnowDrift/);
});
