import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ConversationShellController } from '../src/application/conversation-shell-controller.js';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const css = readFileSync(new URL('../assets/css/rim-seasonal-ui.css', import.meta.url), 'utf8');
const baseCss = readFileSync(new URL('../assets/css/rim.css', import.meta.url), 'utf8');

test('direct-chat header places call, conversation search and overflow at the far right', () => {
  const call = html.indexOf('id="rimChatCallPlaceholder"');
  const search = html.indexOf('id="rimChatSearchButton"');
  const more = html.indexOf('id="rimChatMoreBtn"');
  assert.ok(call > 0 && search > call && more > search, 'call, search and overflow have the intended order');
  assert.match(html.slice(call, more), /disabled aria-disabled="true"/, 'calls remain an explicit unavailable placeholder');
  assert.match(html.slice(search, more), /rimSearchInConversation/);
  assert.doesNotMatch(html, /openChatInfo\(\)/, 'the redundant information action is removed from the header');
  assert.match(html, /id="rimChatHeadActionsLeft" aria-hidden="true"><\/div>/, 'an empty legacy rail preserves older runtime compatibility');
  assert.match(css, /#rimChatHeadActionsLeft\{display:none!important\}/, 'the compatibility rail is never visible');
  assert.match(css, /\.chat-head-actions-right\s*\{[^}]*border-left/);
  assert.match(css, /\.chat-head-info\s*\{[^}]*min-width:0/);
});

test('public user profile uses a full-screen vertical page layout', () => {
  assert.match(css, /#modalRoot \.modal:has\(\.rim-public-profile\)[\s\S]*?position:fixed!important/);
  assert.match(css, /height:100dvh!important/);
  assert.match(css, /\.rim-public-profile-topbar/);
  assert.match(css, /grid-template-columns:minmax\(0,1fr\)!important/);
});

test('New Year theme includes visible holiday identity, snowfall and seasonal sticker shelf', () => {
  assert.match(css, /body\[data-theme="new-year"\] \.topbar::before/);
  assert.match(css, /body\[data-theme="new-year"\] \.brand-title::before\{content:"🎄/);
  assert.match(css, /body\[data-theme="new-year"\] #app::before/);
  assert.match(css, /rimSnowDrift/);
  assert.match(baseCss, /body\[data-theme="new-year"\] \.rim-seasonal-sticker\{display:grid!important\}/);
  assert.match(html, /aria-label="Новогодняя ёлка"/);
  assert.match(html, /aria-label="Фейерверк"/);
});

test('message action sheet keeps Telegram-style reactions and mobile bottom-sheet layout', () => {
  assert.match(css, /\.rim-msg-react-bar\s*\{[\s\S]*?display:grid/);
  assert.match(css, /\.rim-msg-sheet-item\s*\{[\s\S]*?min-height:46px/);
  assert.match(css, /\.rim-msg-sheet-panel\s*\{[\s\S]*?border-radius:20px/);
  assert.match(css, /@media\(max-width:600px\)[\s\S]*?\.rim-msg-sheet-panel/);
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
