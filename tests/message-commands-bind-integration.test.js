import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

test('app.js invokes bindMessageCommandsSurface with client and canSend surface has reverse block', () => {
  const app = readFileSync(join(root, 'src/app.js'), 'utf8');
  const surface = readFileSync(join(root, 'src/composition/message-commands-surface.js'), 'utf8');
  assert.match(app, /bindMessageCommandsSurface\s*\(/);
  assert.match(app, /client:\s*legacy\.db/);
  assert.match(surface, /win\.sendMessage =/);
  assert.doesNotMatch(surface, /__RIM_MESSAGE_COMMANDS_OWNED/);
  assert.match(surface, /revRes|reverseBlock|ограничил переписку/);
  assert.match(surface, /forwardService\.dispose\(\)/);
  assert.match(surface, /ограничил переписку/);
});

test('forward service copies image attachment_path and normalized attachment rows', () => {
  const source = readFileSync(join(root, 'src/application/forward-message-service.js'), 'utf8');
  assert.match(source, /chat_message_attachments/);
  assert.match(source, /attachment_path/);
  assert.match(source, /storage\.from\(["']chat-files["']\)\.copy/);
  assert.match(source, /copiedPaths/);
  assert.match(source, /encrypted_payload/);
  assert.match(source, /sourceScopeInput/);
});

test('message command composition reuses the timeline-owned reply target controller', () => {
  const app = readFileSync(join(root, 'src/app.js'), 'utf8');
  const timeline = readFileSync(join(root, 'src/composition/message-timeline-surface.js'), 'utf8');
  const commands = readFileSync(join(root, 'src/composition/message-commands-surface.js'), 'utf8');
  assert.match(timeline, /container\?\.value\?\.\('replyTargets', replyTargets\)/);
  assert.match(app, /bindMessageCommandsSurface\s*\(\s*\{[\s\S]*?replyTargets,/);
  assert.match(commands, /replyTargets: sharedReplyTargets = null/);
  assert.match(commands, /const replyTargets = sharedReplyTargets \|\| new ReplyTargetController/);
  assert.doesNotMatch(commands, /container\?\.value\?\.\('replyTargets', replyTargets\);\s*win\.setReply/);
});

test('chat audience owns one pinned-message controller shared with chat runtime', () => {
  const app = readFileSync(join(root, 'src/app.js'), 'utf8');
  const audience = readFileSync(join(root, 'src/composition/chat-audience.js'), 'utf8');
  const runtime = readFileSync(join(root, 'src/composition/chat-runtime-surface.js'), 'utf8');
  assert.match(app, /const chatAudience = bindChatAudience/);
  assert.match(app, /const pinnedMessages = chatAudience\.pinnedMessages/);
  assert.match(app, /bindChatRuntimeSurface\s*\(\s*\{[\s\S]*?pinnedMessages,/);
  assert.match(audience, /container\?\.value\?\.\((['"])pinnedMessages\1, pinnedMessages\)/);
  assert.match(runtime, /pinnedMessages: sharedPinnedMessages = null/);
  assert.match(runtime, /const pinnedMessages = sharedPinnedMessages \|\| new PinnedMessagesController/);
  assert.doesNotMatch(runtime, /container\?\.value\?\.\('pinnedMessages', pinnedMessages\);\s*const previousOpenPinnedMessages/);
});


test('sticker and image sends share the per-conversation queue and retain failed image IDs', () => {
  const surface = readFileSync(join(root, 'src/composition/message-commands-surface.js'), 'utf8');
  const stickerStart = surface.indexOf('win.sendSticker =');
  const imageStart = surface.indexOf('win.sendImage =');
  const editStart = surface.indexOf('win.editMessage =');
  assert.ok(stickerStart >= 0 && imageStart > stickerStart && editStart > imageStart);
  const stickerBlock = surface.slice(stickerStart, imageStart);
  const imageBlock = surface.slice(imageStart, editStart);
  assert.match(stickerBlock, /messageSendQueue\.enqueue\(/);
  assert.match(stickerBlock, /clientMessageId/);
  assert.match(stickerBlock, /replyToMessageId/);
  assert.match(imageBlock, /messageSendQueue\.enqueue\(/);
  assert.match(imageBlock, /pendingImageClientIds\.get\(file\)/);
  assert.match(imageBlock, /if \(result\?\.ok\)/);
  const imageSuccessBlock = imageBlock.slice(imageBlock.indexOf('if (result?.ok)'));
  assert.match(imageSuccessBlock, /pendingImageClientIds\\.delete\\(file\\)/);
  assert.match(imageSuccessBlock, /input\\.value = ''/);
  assert.match(imageBlock, /if \\(result\\?\\.ok\\) \\{[\\s\\S]*?pendingImageClientIds\\.delete\\(file\\);[\\s\\S]*?input\\.value = ''[\\s\\S]*?\\}/);
});

test('composer sends are queued per conversation with stable optimistic IDs', () => {
  const surface = readFileSync(join(root, 'src/composition/message-commands-surface.js'), 'utf8');
  assert.match(surface, /new MessageSendQueueService\(\)/);
  assert.match(surface, /messageSendQueue\.enqueue\(sendQueueKey/);
  assert.match(surface, /sendTextToConversation/);
  assert.match(surface, /_rimPending: true/);
  assert.doesNotMatch(surface, /__RIM_MESSAGE_SEND_PENDING/);
});
