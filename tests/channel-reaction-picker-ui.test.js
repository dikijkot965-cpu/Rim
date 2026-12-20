import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const controller = fs.readFileSync(new URL('../src/application/channel-feed-controller.js', import.meta.url), 'utf8');
const styles = fs.readFileSync(new URL('../assets/css/rim.css', import.meta.url), 'utf8');

test('opening the channel reaction picker does not focus search or summon the mobile keyboard', () => {
  assert.match(controller, /this\.#[\s\S]*?case 'toggle-reactions'/);
  assert.doesNotMatch(controller, /data-rim-emoji-search['"]\)\]\?\.focus/);
  assert.match(controller, /Keep the picker keyboard-neutral/);
});

test('channel reaction picker is a compact anchored popover, not a full-width expanding row', () => {
  assert.match(styles, /\.rim-cf-reactions\{position:relative;/);
  assert.match(styles, /\.rim-cf-reaction-picker\{position:absolute;left:0;bottom:calc\(100% \+ 8px\)/);
  assert.match(styles, /width:min\(300px,calc\(100vw - 32px\)\)/);
  assert.doesNotMatch(styles, /\.rim-cf-reaction-picker\{flex:1 0 100%;/);
});
