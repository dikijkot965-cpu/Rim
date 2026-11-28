import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');

test('create menu is delegated from document capture phase', () => {
  assert.match(html, /document\.addEventListener\('click',[\s\S]{0,350}#rimCreateHandle,#rimCreateFab[\s\S]{0,250}, true\);/);
  assert.match(html, /group:\s*window\.rimOpenGroupCreate\s*\|\|\s*window\.newGroupChat/);
  assert.match(html, /channel:\s*window\.createChannel/);
  assert.doesNotMatch(html, /getElementById\('rimCreateFab'\)\?\.addEventListener/);
});

test('feed compose and publish actions are delegated and late-bound', () => {
  assert.match(html, /#rimFeedComposeBtn,#rimFeedCreatePrompt,\[data-close-feed-compose\],#rimFeedPublishBtn/);
  assert.match(html, /void publishFeedPost\(\)/);
  assert.match(html, /const _publishFeedPost = publishFeedPost;[\s\S]{0,120}publishFeedPost = async function/);
  assert.doesNotMatch(html, /getElementById\('rimFeedPublishBtn'\)\?\.addEventListener/);
});

test('opening a missing feed composer reports a visible diagnostic instead of silently returning', () => {
  assert.match(html, /RIM feed composer is missing from the current document/);
  assert.match(html, /Не удалось открыть форму поста: окно создания не найдено/);
});
