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
  assert.ok((block.match(/if \(!isSameAccount\(\)\) return null;/g) || []).length >= 5,
    'account identity must be rechecked after asynchronous query groups');
  const preferenceWrite = block.indexOf('localStorage.setItem(feedPrefsStorageKey()');
  assert.ok(preferenceWrite > -1);
  assert.ok(block.lastIndexOf('if (!isSameAccount()) return null;', preferenceWrite) < preferenceWrite,
    'account identity must be checked before writing user preferences');
});


test('cached feed is painted before the remote read pipeline starts', () => {
  const start = html.indexOf('let feedRenderRequestId = 0;');
  const end = html.indexOf('// Imperial: override renderers to use supabase', start);
  const block = html.slice(start, end);
  const cacheRead = block.indexOf('const cachedBeforeFetch');
  const cachePaint = block.indexOf('_renderFeedListWindow();', cacheRead);
  const request = block.indexOf('const requestId = ++feedRenderRequestId');
  const remote = block.indexOf('await sbListFeedPosts(requestedMode)');
  assert.ok(cacheRead >= 0 && cachePaint > cacheRead);
  assert.ok(request > cachePaint, 'cached posts must paint before request bookkeeping');
  assert.ok(remote > request, 'remote enrichment starts after the cached first paint');
});

test('visible feed author avatars use eager loading and high fetch priority', () => {
  assert.match(html, /posts\.map\(\(p, index\) =>/);
  assert.match(html, /loading="\$\{index < 6 \? "eager" : "lazy"\}"/);
  assert.match(html, /fetchpriority="\$\{index < 6 \? "high" : "auto"\}"/);
});


test('primary feed posts query overlaps personalization reads on cold startup', () => {
  const start = html.indexOf('async function sbListFeedPosts(mode)');
  const end = html.indexOf('async function sbToggleFeedLike', start);
  const block = html.slice(start, end);
  const preferences = block.indexOf('const preferencePromise');
  const postsQuery = block.indexOf("db.from('feed_posts')");
  const joined = block.indexOf('Promise.all([query, preferencePromise])');
  assert.ok(preferences >= 0 && postsQuery > preferences);
  assert.ok(joined > postsQuery, 'the primary feed query and preferences resolve together');
  assert.ok(block.indexOf('await Promise.all([query, preferencePromise])') > postsQuery);
});


test('feed paints base posts before secondary likes comments saves and media signing finish', () => {
  const start = html.indexOf('async function sbListFeedPosts(mode)');
  const end = html.indexOf('async function sbToggleFeedLike', start);
  const block = html.slice(start, end);
  const secondary = block.indexOf('const enrichmentPromise = Promise.all([');
  const returned = block.indexOf('return basePosts;', secondary);
  assert.ok(secondary >= 0 && returned > secondary);
  assert.ok(block.includes("Object.defineProperty(basePosts, '_rimEnrichmentPromise'"));
  const wrapperStart = html.indexOf('window.renderFeedList = async function()');
  const wrapperEnd = html.indexOf('const _openFeedComments', wrapperStart);
  const wrapper = html.slice(wrapperStart, wrapperEnd);
  assert.ok(wrapper.indexOf('const enrichment = remote._rimEnrichmentPromise') > -1);
  const enrichmentStart = wrapper.indexOf('const enrichment = remote._rimEnrichmentPromise');
  assert.ok(wrapper.indexOf('_renderFeedListWindow();', enrichmentStart) > enrichmentStart);
});


test('feed resolves stored author avatar paths before the base post first paint', () => {
  const start = html.indexOf('async function sbListFeedPosts(mode)');
  const end = html.indexOf('async function sbToggleFeedLike', start);
  const block = html.slice(start, end);
  assert.match(block, /select\('id,username,display_name,avatar_url,avatar_path'\)/);
  assert.match(block, /db\.storage\.from\('avatars'\)\.createSignedUrls\(avatarPaths, 1800\)/);
  assert.ok(block.indexOf('createSignedUrls(avatarPaths') < block.indexOf('return basePosts;'));
});
