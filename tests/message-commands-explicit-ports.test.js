import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const surfaceUrl = new URL('../src/composition/message-commands-surface.js', import.meta.url);
const appUrl = new URL('../src/app.js', import.meta.url);

test('message command surface receives timeline and composer operations as explicit ports', async () => {
  const [surface, app] = await Promise.all([
    readFile(surfaceUrl, 'utf8'),
    readFile(appUrl, 'utf8')
  ]);

  for (const port of ['renderMessages', 'loadMessages', 'resizeComposer', 'cancelReply']) {
    assert.match(surface, new RegExp('\\b' + port + ' = null\\b'));
    assert.match(app, new RegExp(port + ':'));
  }

  assert.match(app, /loadMessages: timelineSurface\\.loadAndMarkActiveTimeline/);
  assert.match(app, /cancelReply: \\(\\) => replyTargets\\.cancel\\(\\)/);

  // The legacy globals are intentionally retained as compatibility fallbacks,
  // but must not be used throughout the command handlers.
  assert.equal((surface.match(/win\\.renderMessages\\?\\./g) || []).length, 1);
  assert.equal((surface.match(/win\\.loadMessages\\?\\./g) || []).length, 1);
  assert.equal((surface.match(/win\\.resizeComposer\\?\\./g) || []).length, 1);
  assert.equal((surface.match(/win\\.cancelReply\\?\\./g) || []).length, 1);
});
