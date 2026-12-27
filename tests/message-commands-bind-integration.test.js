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
