import test from 'node:test';
import assert from 'node:assert/strict';
import { bindLegacyEntrypointSurface } from '../src/composition/legacy-entrypoint-surface.js';
test('message text rendering does not wait for network-backed decorations or receipts',async()=>{
 const calls=[];let releaseDecorations,releaseReceipts;
 const windowRef={async renderMessages(){calls.push('original');}};
 bindLegacyEntrypointSurface({
  conversationList:{paintList(){},async refresh(){}},
  conversationState:{sort(){},async hydrateActivity(){},async refreshUnread(){},async startRealtime(){},markActiveConversationRead(){}},
  messageListRenderer:{async render(){calls.push('text');}},
  messageDecorations:{decorate(){calls.push('decorations-start');return new Promise(resolve=>{releaseDecorations=resolve;});}},
  readReceipts:{render(){calls.push('receipts-start');return new Promise(resolve=>{releaseReceipts=resolve;});}},
  logger:{warn(){}},windowRef
 });
 await windowRef.renderMessages();
 assert.deepEqual(calls,['text','decorations-start','receipts-start']);releaseDecorations();releaseReceipts();
});

test('markConversationRead restores the previous global handler on disposal', () => {
 const previous = () => 'previous';
 const windowRef = { markConversationRead: previous };
 const cleanups = [];
 const bound = bindLegacyEntrypointSurface({
  conversationList:{paintList(){},async refresh(){},async load(){}},
  conversationState:{sort(){},async hydrateActivity(){},async refreshUnread(){},async startRealtime(){},markActiveConversationRead(){return 'marked';}},
  messageListRenderer:{async render(){}},
  messageDecorations:{decorate(){}},
  readReceipts:{render(){}},
  lifecycle:{add(dispose){cleanups.push(dispose);}},
  windowRef
 });
 assert.notEqual(windowRef.markConversationRead, previous);
 assert.equal(windowRef.markConversationRead(), 'marked');
 for (const dispose of cleanups.reverse()) dispose();
 assert.equal(windowRef.markConversationRead, previous);
 bound.entrypoints.dispose();
});

test('markConversationRead removes its temporary global when no previous handler existed', () => {
 const windowRef = {};
 const cleanups = [];
 bindLegacyEntrypointSurface({
  conversationList:{paintList(){},async refresh(){},async load(){}},
  conversationState:{sort(){},async hydrateActivity(){},async refreshUnread(){},async startRealtime(){},markActiveConversationRead(){}},
  messageListRenderer:{async render(){}},
  messageDecorations:{decorate(){}},
  readReceipts:{render(){}},
  lifecycle:{add(dispose){cleanups.push(dispose);}},
  windowRef
 });
 assert.equal(typeof windowRef.markConversationRead, 'function');
 for (const dispose of cleanups.reverse()) dispose();
 assert.equal(Object.hasOwn(windowRef, 'markConversationRead'), false);
});
