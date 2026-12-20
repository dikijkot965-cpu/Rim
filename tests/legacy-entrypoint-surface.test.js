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
