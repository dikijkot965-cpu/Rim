import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');

test('feed publish click is delegated and resolves the current publisher at click time', () => {
  assert.match(html, /document\.addEventListener\('click',[\s\S]{0,400}#rimFeedComposeBtn,#rimFeedCreatePrompt,\[data-close-feed-compose\],#rimFeedPublishBtn[\s\S]{0,300}void publishFeedPost\(\)/);
  assert.match(html, /const _publishFeedPost = publishFeedPost;[\s\S]{0,120}publishFeedPost = async function/);
  assert.doesNotMatch(html, /rimFeedPublishBtn[^\n]*addEventListener\('click',\s*publishFeedPost\)/);
});

test('feed publishing prevents duplicate concurrent submissions and surfaces the real backend error', () => {
  assert.match(html, /window\.__RIM_FEED_PUBLISHING/);
  assert.match(html, /publishButton\.disabled = true/);
  assert.match(html, /window\.__RIM_FEED_LAST_ERROR/);
  assert.match(html, /Публикация не создана:/);
  assert.match(html, /finally\s*\{[\s\S]{0,180}publishButton\.disabled = false/);
});

test('legacy feed compose button delegates persistence to the modular application service', () => {
  const app = readFileSync(new URL('../src/app.js', import.meta.url), 'utf8');
  const composition = readFileSync(new URL('../src/composition/feed-surface.js', import.meta.url), 'utf8');
  const service = readFileSync(new URL('../src/application/feed-post-command-service.js', import.meta.url), 'utf8');
  assert.match(html, /window\.__RIM_FEED_PUBLISHER/);
  assert.match(app, /bindFeedSurface/);
  assert.match(composition, /new FeedPostCommandService/);
  assert.match(service, /from\('feed_posts'\)\.insert/);
});
