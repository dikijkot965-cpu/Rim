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
