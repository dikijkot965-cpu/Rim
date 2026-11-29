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
