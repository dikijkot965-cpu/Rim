import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ConversationShellController } from '../src/application/conversation-shell-controller.js';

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


test('header long-press search is cancelled by scroll movement and short tap still opens profile', () => {
  const handlers = {};
  const header = {
    addEventListener(type, handler) { handlers[type] = handler; },
    removeEventListener(type) { delete handlers[type]; }
  };
  const calls = [];
  const windowRef = {
    rimSearchInConversation() { calls.push('search'); },
    openUserProfile(id) { calls.push('profile:' + id); }
  };
  const documentRef = { querySelector: () => header, getElementById: () => null };
  const controller = new ConversationShellController({ documentRef, windowRef });
  controller.paintProvisionalHeader({ id: 'dm-1', type: 'direct', other_user_id: 'peer-1' });
  const realSetTimeout = globalThis.setTimeout;
  const realClearTimeout = globalThis.clearTimeout;
  let timer = null;
  let timerId = 0;
  globalThis.setTimeout = callback => { timer = callback; return ++timerId; };
  globalThis.clearTimeout = id => { if (id === timerId) timer = null; };
  const event = (target = { id: 'header', closest: () => null }, x = 10, y = 10) => ({
    button: 0, isPrimary: true, clientX: x, clientY: y, target,
    preventDefault() {}, stopPropagation() {}
  });
  try {
    handlers.pointerdown(event());
    handlers.pointerup();
    assert.deepEqual(calls, [], 'short press on free header does not launch search');

    handlers.pointerdown(event());
    handlers.pointermove(event(undefined, 25, 10));
    assert.equal(timer, null, 'movement beyond the tap threshold cancels long press');
    assert.deepEqual(calls, [], 'scroll gesture must not launch search');

    handlers.pointerdown(event());
    const heldTimer = timer;
    heldTimer?.();
    assert.deepEqual(calls, ['search'], 'stationary long press launches chat search');
    handlers.click(event({ id: 'chatHeadName', closest: () => ({ id: 'chatHeadName' }) }));
    assert.deepEqual(calls, ['search'], 'synthetic click after long press is suppressed');

    handlers.click(event({ id: 'chatHeadName', closest: selector => selector === 'button,a,input,textarea,select,[data-rim-header-action]' ? null : ({ id: 'chatHeadName' }) }));
    assert.deepEqual(calls, ['search', 'profile:peer-1'], 'ordinary tap on peer name opens profile');

    handlers.click(event({ id: 'chatHeadStatus', closest: selector => selector === 'button,a,input,textarea,select,[data-rim-header-action]' ? null : null }));
    assert.deepEqual(calls, ['search', 'profile:peer-1', 'profile:peer-1'], 'tap on free header space opens the peer profile');

    handlers.click(event({ id: 'rimChatMoreBtn', closest: selector => selector === 'button,a,input,textarea,select,[data-rim-header-action]' ? ({ id: 'rimChatMoreBtn' }) : null }));
    assert.deepEqual(calls, ['search', 'profile:peer-1', 'profile:peer-1'], 'header actions remain isolated from profile navigation');
  } finally {
    globalThis.setTimeout = realSetTimeout;
    globalThis.clearTimeout = realClearTimeout;
    controller.dispose();
  }
});
