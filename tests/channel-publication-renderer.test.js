import test from 'node:test';
import assert from 'node:assert/strict';
import { renderChannelPublicationList } from '../src/application/channel-publication-renderer.js';

const channel = { id: 'channel-1', title: 'Новости', is_public: true };

test('renders complete publication cards with author, media, counts and comment controls', () => {
  const html = renderChannelPublicationList({
    channel,
    joined: true,
    userId: 'u1',
    posts: [{ id: 'post-1', author_id: 'u2', body: '<script>bad()</script>', created_at: '2026-12-20T10:00:00Z' }],
    profileById: { u2: { display_name: 'Автор' } },
    reactions: [
      { post_id: 'post-1', user_id: 'u1', emoji: '🔥' },
      { post_id: 'post-1', user_id: 'u3', emoji: '🔥' }
    ]
  });
  assert.match(html, /rim-cf-post/);
  assert.match(html, /Автор/);
  assert.match(html, /data-rim-cf-action="comments"/);
  assert.match(html, /data-emoji="🔥">🔥<span>2<\/span>/);
  assert.doesNotMatch(html, /data-emoji="👍"|data-emoji="❤️"|data-emoji="👏"|data-emoji="🎉"/);
  assert.match(html, /data-comment-count="0"/);
  assert.doesNotMatch(html, /class="rim-cf-comments"|class="rim-cf-comment-form"/);
  assert.match(html, /&lt;script&gt;bad\(\)&lt;\/script&gt;/);
  assert.doesNotMatch(html, /<script>bad/);
});

test('manager actions are rendered only for managers', () => {
  const post = { id: 'post-1', body: 'Text', created_at: '2026-12-20T10:00:00Z' };
  const subscriber = renderChannelPublicationList({ channel, posts: [post], manager: false });
  const manager = renderChannelPublicationList({ channel, posts: [post], manager: true });
  assert.doesNotMatch(subscriber, /data-rim-cf-action="delete-post"/);
  assert.match(manager, /data-rim-cf-action="delete-post"/);
});

test('E2E posts do not expose plaintext reaction or comment actions', () => {
  const html = renderChannelPublicationList({
    channel: { ...channel, e2e_mode: 'required' },
    joined: true,
    posts: [{ id: 'post-e2e', body: 'Encrypted locally', _rimE2E: true, created_at: '2026-12-20T10:00:00Z' }]
  });
  assert.doesNotMatch(html, /data-rim-cf-action="react"/);
  assert.doesNotMatch(html, /data-rim-cf-action="comments"/);
  assert.doesNotMatch(html, /rim-cf-comment-toggle|rim-cf-comment-form/);
});

test('escapes reaction emoji attributes and preserves date separators', () => {
  const html = renderChannelPublicationList({
    channel,
    posts: [
      { id: 'a', body: 'one', created_at: '2026-12-20T10:00:00Z' },
      { id: 'b', body: 'two', created_at: '2026-12-20T11:00:00Z' },
      { id: 'c', body: 'three', created_at: '2026-12-21T11:00:00Z' }
    ],
    reactions: [{ post_id: 'a', user_id: 'x', emoji: '🔥" onmouseover="x' }]
  });
  assert.equal((html.match(/rim-cf-date-separator/g) || []).length, 2);
  assert.match(html, /data-emoji="🔥&quot; onmouseover=&quot;x"/);
  assert.doesNotMatch(html, /data-emoji="🔥" onmouseover=/);
});

test('renders Telegram-like channel message structure with compact attribution and message timestamp', () => {
  const html = renderChannelPublicationList({
    channel,
    posts: [{
      id: 'post-meta', author_id: 'u2', body: 'Caption text',
      created_at: '2026-12-20T10:00:00Z', edited_at: '2026-12-20T10:05:00Z'
    }],
    profileById: { u2: { display_name: 'Автор' } }
  });
  assert.match(html, /class="rim-cf-post-topline"/);
  assert.match(html, /class="rim-cf-post-channel-label">Новости/);
  assert.match(html, /class="rim-cf-post-meta time"/);
  assert.match(html, /datetime="2026-12-20T10:00:00Z"/);
  assert.match(html, /class="rim-cf-post-edited">изменено/);
  assert.match(html, /aria-label="Публикация канала Новости, автор Автор"/);
  assert.doesNotMatch(html, /rim-cf-post-author/);
});

test('malformed post and reaction rows are ignored without crashing the feed', () => {
  const html = renderChannelPublicationList({
    channel,
    posts: [null, 42, { id: 'valid', body: 'valid body', created_at: Symbol('invalid-date') }],
    reactions: [null, 42, { post_id: 'valid', emoji: '🔥' }]
  });
  assert.match(html, /valid body/);
  assert.doesNotMatch(html, /undefined|NaN/);
  assert.equal(renderChannelPublicationList({ posts: { not: 'an array' } }).includes('Публикаций пока нет'), true);
  assert.equal(renderChannelPublicationList(null).includes('Публикаций пока нет'), true);
});

test('reaction row only renders reactions that users actually selected', () => {
  const html = renderChannelPublicationList({ channel, posts: [{ id: 'post-reactions', body: 'No reactions yet', created_at: '2026-12-20T10:00:00Z' }] });
  assert.match(html, /class="rim-cf-reaction-more reaction btn-icon"/);
  assert.match(html, /class="rim-cf-reaction-more reaction btn-icon"[^>]*><svg/);
  assert.doesNotMatch(html, /aria-label="Все реакции">🙌/);
  assert.doesNotMatch(html, /data-rim-cf-action="react" data-post-id="post-reactions"/);
  assert.doesNotMatch(html, /data-emoji="👍"|data-emoji="❤️"|data-emoji="🔥"|data-emoji="👏"|data-emoji="🎉"/);
});

test('comment affordance is a compact entry point and never embeds the discussion in the feed card', () => {
  const html = renderChannelPublicationList({ channel, posts: [{ id: 'post-comments', body: 'Post', created_at: '2026-12-20T10:00:00Z' }] });
  assert.match(html, /class="rim-cf-comment-toggle"/);
  assert.match(html, /data-rim-cf-action="comments"/);
  assert.doesNotMatch(html, /class="rim-cf-comments"|class="rim-cf-comment-form"/);
});
