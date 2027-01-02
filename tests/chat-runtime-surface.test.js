import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
test('chat runtime composition preserves controller initialization and lifecycle ownership', async () => {
  const source = await readFile(new URL('../src/composition/chat-runtime-surface.ts', import.meta.url), 'utf8');
  const order = ['new ReadReceiptController', 'new MessageDecorationsController', 'new MessageListRenderer', 'new PinnedMessagesController', 'new VoiceMessageController', 'new TypingPresenceController', 'new OwnPresenceController'];
  for (let index = 1; index < order.length; index++) assert.ok(source.indexOf(order[index - 1]) < source.indexOf(order[index]));
  assert.match(source, /__RIM_READ_RECEIPTS_OWNED/);
  assert.match(source, /__RIM_MESSAGE_DECORATIONS_OWNED/);
  assert.match(source, /__RIM_VOICE_OWNED/);
  assert.match(source, /unsubscribeVoiceAuth/);
  assert.match(source, /unsubscribeOwnPresenceAuth/);
});

test('chat runtime globals are restored through ownership-aware leases', async () => {
  const source = await readFile(new URL('../src/composition/chat-runtime-surface.ts', import.meta.url), 'utf8');
  assert.match(source, /bindOwnedGlobal/);
  for (const key of [
    '__RIM_READ_RECEIPTS_OWNED',
    '__RIM_MESSAGE_DECORATIONS_OWNED',
    'openPinnedMessages',
    'refreshPinnedMessageBanner',
    '__rimMessageListRenderer',
    '__RIM_VOICE_OWNED',
    'rimStartVoiceMessage',
    '__RIM_TYPING_PRESENCE_OWNED',
    '__RIM_OWN_PRESENCE_OWNED'
  ]) {
    assert.match(source, new RegExp(`bindGlobal\\(['"]${key}['"]`));
  }
  assert.doesNotMatch(source, /__RIM_(?:READ_RECEIPTS|MESSAGE_DECORATIONS|VOICE|TYPING_PRESENCE|OWN_PRESENCE)_OWNED\\s*=\\s*false/);
});
