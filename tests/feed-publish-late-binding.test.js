import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const html = readFileSync(join(root, 'index.html'), 'utf8');
const service = readFileSync(join(root, 'src/application/feed-post-command-service.js'), 'utf8');
test('Feed publish click is delegated and late-binds the one modular publisher', () => {
  assert.match(html, /#rimFeedComposeBtn,\[data-close-feed-compose\],#rimFeedPublishBtn/);
  assert.match(html, /async function publishFeedPost\(\)[\s\S]{0,500}__RIM_FEED_PUBLISHER/);
  assert.match(html, /__RIM_APP_MODULES_READY_PROMISE/);
  assert.doesNotMatch(html, /_publishFeedPost|rimFeedCreatePrompt/);
});
test('Feed has one client-side feed_posts insert owner and no inline/local fallback', () => {
  assert.match(service, /from\((['"])feed_posts\\1\)\.insert/);
  assert.doesNotMatch(html, /async function sbCreateFeedPost|Пост опубликован в ленту|hasRemoteSession/);
  assert.match(html, /Модуль публикации Ленты не подключён/);
});
test('publisher remains responsible for media and cleanup of partial failures', () => {
  assert.match(service, /publishFromComposer/);
  assert.match(service, /rim_feed_post_media/);
  assert.match(service, /cleanupError/);
});

test('cancelling the feed composer preserves draft text and removes discarded attachment placeholders', () => {
  const body = html.match(/function closeFeedCompose\(\) \{[\s\S]*?\n  \}/)?.[0] || '';
  assert.match(body, /textInput\.value = textInput\.value\.replace/);
  assert.match(body, /saveFeedDraft\(\)/);
  assert.match(body, /modal\._pendingFiles = \[\]/);
  assert.match(body, /rimFeedComposePreview/);
});

test('composer enforces the five-file publishing limit at selection time', () => {
  const start = html.indexOf('function setFeedPendingFiles');
  const end = html.indexOf("document.getElementById('rimFeedImageInput')?.addEventListener", start);
  const body = html.slice(start, end);
  assert.match(body, /modal\._pendingFiles\.length >= 5/);
  assert.match(body, /не более 5 файлов/);
});
