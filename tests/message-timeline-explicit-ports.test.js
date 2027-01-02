import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const surfaceUrl = new URL('../src/composition/message-timeline-surface.js', import.meta.url);
const appUrl = new URL('../src/app.js', import.meta.url);

test('message timeline surface receives rendering, navigation and read-state ports explicitly', async () => {
  const [surface, app] = await Promise.all([
    readFile(surfaceUrl, 'utf8'),
    readFile(appUrl, 'utf8')
  ]);

  for (const port of ['renderMessages', 'openConversation', 'markConversationRead']) {
    assert.match(surface, new RegExp('\\\\b' + port + ' = null\\\\b'));
    assert.match(app, new RegExp(port + ':'));
  }

  assert.match(app, /renderMessages: \\(\\) => window\\.renderMessages\\?\\.\\(\\)/);
  assert.match(app, /openConversation: id => window\\.openConversation\\?\\.\\(id\\)/);
  assert.match(app, /markConversationRead: \\(\\) => window\\.markConversationRead\\?\\.\\(\\)/);

  // Browser APIs remain window-backed; application actions have one bounded
  // compatibility fallback each for non-composition embedders.
  assert.equal((surface.match(/win\\.renderMessages\\?\\./g) || []).length, 1);
  assert.equal((surface.match(/win\\.openConversation\\?\\./g) || []).length, 1);
  assert.equal((surface.match(/win\\.markConversationRead\\?\\./g) || []).length, 1);
});
