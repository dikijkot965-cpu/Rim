import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');

test('feed renderer rejects out-of-order responses and account/mode switches', () => {
  const start = html.indexOf('let feedRenderRequestId = 0;');
  const end = html.indexOf('// Imperial: override renderers to use supabase', start);
  assert.notEqual(start, -1, 'feed request epoch must be present');
  assert.ok(end > start, 'feed renderer block must be present');
  const block = html.slice(start, end);
  assert.match(block, /const requestId = \+\+feedRenderRequestId/);
  assert.match(block, /const requestedUserId = String\(rimUserId\(\) \|\| ''\)/);
  assert.match(block, /const requestedMode = getFeedMode\(\)/);
  assert.match(block, /requestId !== feedRenderRequestId/);
  assert.match(block, /requestedUserId !== String\(rimUserId\(\) \|\| ''\)/);
  assert.match(block, /requestedMode !== getFeedMode\(\)/);
  assert.ok(block.indexOf(') return;') < block.indexOf('saveFeedPosts('),
    'stale response guard must run before writing the shared feed cache');
});

test('optimistic local posts are retained only for their owning account', () => {
  const start = html.indexOf('let feedRenderRequestId = 0;');
  const end = html.indexOf('// Imperial: override renderers to use supabase', start);
  const block = html.slice(start, end);
  assert.match(block, /post\?\._remote === true/);
  assert.match(block, /String\(post\?\.authorId \|\| ''\) === requestedUserId/);
  assert.match(block, /const localPosts = _loadFeedPostsLocal\(\)\.filter/);
});

test('feed read pipeline stops before writing preferences or returning another account data', () => {
  const start = html.indexOf('async function sbListFeedPosts(mode)');
  const end = html.indexOf('async function sbToggleFeedLike', start);
  assert.notEqual(start, -1, 'Supabase feed reader must be present');
  assert.ok(end > start, 'Supabase feed reader block must be present');
  const block = html.slice(start, end);
  assert.match(block, /const uid = rimUserId\(\)/);
  assert.match(block, /const isSameAccount = \(\) => String\(rimUserId\(\) \|\| ''\) === String\(uid \|\| ''\)/);
  assert.ok((block.match(/if \(!isSameAccount\(\)\) return null;/g) || []).length >= 6,
    'account identity must be rechecked after asynchronous query groups');
  const preferenceWrite = block.indexOf('localStorage.setItem(feedPrefsStorageKey()');
  assert.ok(preferenceWrite > -1);
  assert.ok(block.lastIndexOf('if (!isSameAccount()) return null;', preferenceWrite) < preferenceWrite,
    'account identity must be checked before writing user preferences');
});
