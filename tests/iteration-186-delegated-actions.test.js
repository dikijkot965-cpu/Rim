import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');
test('create menu is delegated and has one group/channel route', async () => {
  assert.match(html, /document\.addEventListener\('click',[\s\S]{0,350}#rimCreateHandle,#rimCreateFab/);
  assert.match(html, /window\.__RIM_APP_MODULES_READY_PROMISE/);
  assert.match(html, /event\.stopImmediatePropagation\(\)/);
  assert.doesNotMatch(html, /openCreateSheet|rimCreateSheet/);
  const nav = await readFile(new URL('../src/application/navigation-pages-controller.js', import.meta.url), 'utf8');
  const more = nav.slice(nav.indexOf('openMore()'), nav.indexOf('openTools()'));
  assert.match(more, /action: 'rimOpenCommunityCreate'/);
  const tools = nav.slice(nav.indexOf('openTools()'));
  assert.doesNotMatch(tools, /action: 'newGroupChat'|action: 'createChannel'/);
  assert.match(html, /community:\s*window\.rimOpenCommunityCreate/);
  assert.doesNotMatch(html, /group:\s*window\.rimOpenGroupCreate|channel:\s*window\.createChannel/);
  assert.doesNotMatch(html, /getElementById\('rimCreateFab'\)\?\.addEventListener/);
});
test('Feed compose and publish actions are delegated and late-bound to the modular service', () => {
  assert.match(html, /#rimFeedComposeBtn,\[data-close-feed-compose\],#rimFeedPublishBtn/);
  assert.match(html, /void publishFeedPost\(\)/);
  assert.match(html, /async function publishFeedPost\(\)[\s\S]{0,500}__RIM_FEED_PUBLISHER/);
  assert.doesNotMatch(html, /_publishFeedPost|rimFeedCreatePrompt/);
});
test('opening a missing feed composer reports a visible diagnostic instead of silently returning', () => {
  assert.match(html, /RIM feed composer is missing from the current document/);
  assert.match(html, /Не удалось открыть форму поста: окно создания не найдено/);
});
