import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');

test('retired creation fallback is absent from the runtime and source tree', () => {
  assert.doesNotMatch(html, /rim-creation-fallback\\.js/);
  assert.equal(fs.existsSync(path.join(root, 'assets/js/rim-creation-fallback.js')), false);
});

test('canonical Feed composer and modular publisher remain wired', () => {
  assert.match(html, /function openFeedCompose\\(\\)/);
  assert.match(html, /function closeFeedCompose\\(\\)/);
  assert.match(html, /#rimFeedComposeBtn/);
  assert.match(html, /__RIM_FEED_PUBLISHER/);
  const composition = fs.readFileSync(path.join(root, 'src/composition/feed-surface.js'), 'utf8');
  assert.match(composition, /FeedPostCommandService/);
  assert.match(composition, /__RIM_FEED_PUBLISHER/);
});
