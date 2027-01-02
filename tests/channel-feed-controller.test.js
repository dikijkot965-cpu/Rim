import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { ChannelFeedController, isCommentSwipeReplyGesture, sanitizeChannelMediaUrl } from '../src/application/channel-feed-controller.js';
import { Ok, Err } from '../src/core/result.js';
const commentReplyMigration = await fs.promises.readFile(new URL('../supabase/migrations/20261220053400_rim_channel_comment_replies.sql', import.meta.url), 'utf8');

function createShell(overrides = {}) {
  return {
    channel: {
      id: 'ch1',
      title: 'Новости <x>',
      description: 'Описание',
      username: 'news',
      is_public: true,
      owner_id: 'owner-1',
      avatar_path: null,
      ...(overrides.channel || {})
    },
    membership: overrides.membership === undefined ? { role: 'member' } : overrides.membership,
    posts: overrides.posts || [
      { id: 'p1', author_id: 'owner-1', body: 'Первый пост', created_at: '2026-01-01T00:00:00Z' }
    ],
    polls: overrides.polls || [],
    avatarUrl: overrides.avatarUrl || '',
    joined: overrides.joined !== undefined ? overrides.joined : true,
    role: overrides.role || 'member'
  };
}

function createDocument({ persistentQueries = false } = {}) {
  const bodyChildren = [];
  const body = {
    appendChild(node) { bodyChildren.push(node); },
    children: bodyChildren
  };
  const doc = {
    body,
    createElement(tag) {
      const queryNodes = new Map();
      const el = {
        tagName: tag.toUpperCase(),
        id: '',
        innerHTML: '',
        isConnected: true,
        classList: { contains() { return false; }, toggle() { return true; } },
        querySelector(selector) {
          if (!persistentQueries) {
            if (selector === '.rim-cf-scroll') return { innerHTML: '', isConnected: true };
            if (selector === '.rim-cf-feed-state') return { textContent: '' };
            return null;
          }
          if (!queryNodes.has(selector)) {
            queryNodes.set(selector, selector === '.rim-cf-scroll' ? { innerHTML: '', isConnected: true } : { textContent: '' });
          }
          return queryNodes.get(selector);
        },
        addEventListener() {},
        removeEventListener() {},
        remove() {
          el.isConnected = false;
          const index = bodyChildren.indexOf(el);
          if (index >= 0) bodyChildren.splice(index, 1);
        }
      };
      return el;
    },
    getElementById(id) {
      return bodyChildren.find(node => node.id === id && node.isConnected !== false) || null;
    }
  };
  return doc;
}

test('ChannelFeedController opens shell then enrichment without inline ID handlers', async () => {
  const documentRef = createDocument();
  const shell = createShell();
  const repository = {
    getShell: async () => Ok(shell),
    getEnrichment: async () => Ok({
      reactions: [{ post_id: 'p1', user_id: 'u1', emoji: '👍' }],
      votes: [],
      profileById: { 'owner-1': { id: 'owner-1', username: 'tsar', display_name: 'Император' } }
    })
  };

  const controller = new ChannelFeedController({
    repository,
    getUser: () => ({ id: 'u1' }),
    documentRef,
    windowRef: { currentChannel: null },
    notify: () => {}
  });

  const result = await controller.open('ch1');
  assert.ok(result);
  assert.equal(documentRef.getElementById('rimChannelFull')?.id, 'rimChannelFull');
  const html = documentRef.getElementById('rimChannelFull').innerHTML;
  assert.match(html, /Новости &lt;x&gt;/);
  assert.match(html, /data-rim-cf-action="close"/);
  assert.doesNotMatch(html, /onclick="rimLeaveChannel/);
  controller.dispose();
});

test('ChannelFeedController mounts a loading surface before the channel repository responds', async () => {
  const documentRef = createDocument();
  let resolveShell;
  const controller = new ChannelFeedController({
    repository: {
      getShell: () => new Promise(resolve => { resolveShell = () => resolve(Ok(createShell())); }),
      getEnrichment: async () => Ok({ reactions: [], votes: [], profileById: {} })
    },
    getUser: () => ({ id: 'u1' }), documentRef, windowRef: {}, notify: () => {}
  });
  const pending = controller.open('ch1');
  const loading = documentRef.getElementById('rimChannelFull');
  assert.ok(loading);
  assert.match(loading.innerHTML, /Загрузка канала/);
  assert.match(loading.innerHTML, /rim-cf-loading-card/);
  resolveShell();
  await pending;
  assert.match(documentRef.getElementById('rimChannelFull').innerHTML, /Новости &lt;x&gt;/);
  controller.dispose();
});

test('ChannelFeedController completes the first feed render without waiting for media signing', async () => {
  const documentRef = createDocument();
  let releaseMedia;
  const repository = {
    getShell: async () => Ok(createShell()),
    signPosts: () => new Promise(resolve => { releaseMedia = () => resolve(Ok([])); }),
    getEnrichment: async () => Ok({ reactions: [], votes: [], profileById: {} })
  };
  const controller = new ChannelFeedController({
    repository, getUser: () => ({ id: 'u1' }), documentRef, windowRef: {}, notify: () => {}
  });
  const result = await controller.open('ch1');
  assert.ok(result);
  assert.ok(documentRef.getElementById('rimChannelFull'));
  assert.match(documentRef.getElementById('rimChannelFull').innerHTML, /Первый пост/);
  assert.equal(typeof releaseMedia, 'function');
  releaseMedia();
  await Promise.resolve();
  controller.dispose();
});

test('ChannelFeedController discards stale open results', async () => {
  const documentRef = createDocument();
  let resolveShell;
  const repository = {
    getShell: () => new Promise(resolve => {
      resolveShell = () => resolve(Ok(createShell()));
    }),
    getEnrichment: async () => Ok({ reactions: [], votes: [], profileById: {} })
  };

  const controller = new ChannelFeedController({
    repository,
    getUser: () => ({ id: 'u1' }),
    documentRef,
    windowRef: {},
    notify: () => {}
  });

  const pending = controller.open('ch1');
  controller.invalidate();
  resolveShell();
  const result = await pending;
  assert.equal(result, null);
  assert.equal(documentRef.getElementById('rimChannelFull'), null);
});

test('ChannelFeedController surfaces shell errors', async () => {
  const messages = [];
  const controller = new ChannelFeedController({
    repository: { getShell: async () => Err(new Error('boom')) },
    getUser: () => ({ id: 'u1' }),
    documentRef: createDocument(),
    windowRef: {},
    notify: message => messages.push(message)
  });
  const result = await controller.open('ch1');
  assert.equal(result, null);
  assert.match(messages.join(' '), /boom/);
});

test('ChannelFeedController close removes the full-page section', async () => {
  const documentRef = createDocument();
  const controller = new ChannelFeedController({
    repository: {
      getShell: async () => Ok(createShell()),
      getEnrichment: async () => Ok({ reactions: [], votes: [], profileById: {} })
    },
    getUser: () => ({ id: 'u1' }),
    documentRef,
    windowRef: {},
    notify: () => {}
  });
  await controller.open('ch1');
  assert.ok(documentRef.getElementById('rimChannelFull'));
  controller.close();
  assert.equal(documentRef.getElementById('rimChannelFull'), null);
});

test('ChannelFeedController loads older posts with bounded cursor pagination', async () => {
  const documentRef = createDocument();
  const shell = createShell({ posts: [
    { id: 'p2', author_id: 'owner-1', body: 'Newer', created_at: '2026-01-02T00:00:00Z' }
  ] });
  const repository = {
    postLimit: 30,
    getShell: async () => Ok({ ...shell, hasMorePosts: true }),
    getEnrichment: async ({ postIds = [] } = {}) => Ok({
      reactions: postIds.map(post_id => ({ post_id, user_id: 'u1', emoji: '👍' })),
      votes: [],
      profileById: { 'owner-1': { username: 'owner' } }
    }),
    getOlderPosts: async () => Ok([
      { id: 'p1', author_id: 'owner-1', body: 'Older', created_at: '2026-01-01T00:00:00Z' }
    ])
  };
  const controller = new ChannelFeedController({
    repository, getUser: () => ({ id: 'u1' }), documentRef,
    windowRef: {}, notify: () => {}
  });
  await controller.open('ch1');
  assert.equal(controller.feedState.posts.length, 1);
  await controller.loadOlderPosts(null);
  assert.deepEqual(controller.feedState.posts.map(post => post.id), ['p2', 'p1']);
  assert.equal(controller.feedState.reactions.length, 2);
  assert.equal(controller.feedState.hasMorePosts, false);
  controller.dispose();
});


test('ChannelFeedController pins a channel post and updates the pinned read model', async () => {
  const documentRef = createDocument();
  const shell = createShell({
    membership: { role: 'admin' },
    posts: [{ id: 'p1', author_id: 'owner-1', body: 'Pinned text', created_at: '2026-01-01T00:00:00Z', is_pinned: false }],
    pinnedPosts: []
  });
  const repository = {
    getShell: async () => Ok(shell),
    getEnrichment: async () => Ok({ reactions: [], votes: [], profileById: { 'owner-1': { username: 'owner' } } }),
    pinPost: async (_postId, pinned) => Ok(pinned)
  };
  const controller = new ChannelFeedController({
    repository, getUser: () => ({ id: 'owner-1' }), documentRef,
    windowRef: {}, notify: () => {}
  });
  await controller.open('ch1');
  await controller.togglePinnedPost(null, 'p1');
  assert.equal(controller.feedState.posts[0].is_pinned, true);
  assert.equal(controller.feedState.pinnedPosts[0].id, 'p1');
  controller.dispose();
});

test('pinned channel summary can jump to its corresponding feed post', () => {
  const source = fs.readFileSync(new URL('../src/application/channel-feed-controller.js', import.meta.url), 'utf8');
  assert.match(source, /data-rim-cf-action="goto-post"/);
  assert.match(source, /case 'goto-post'/);
  assert.match(source, /scrollIntoView/);
});

test('channel feed keeps manager shortcuts in hidden fallback and dedicated management tab', async () => {
  const documentRef = createDocument();
  const shell = createShell({ channel: { discussion_conversation_id: 'discussion-1' } });
  shell.memberCount = 106; shell.managerCount = 3;
  const repository = { getShell: async () => Ok(shell), getEnrichment: async () => Err(new Error('defer enriched view')) };
  const controller = new ChannelFeedController({ repository, getUser: () => ({ id: 'owner-1' }), documentRef, windowRef: {}, notify: () => {} });
  await controller.open('ch1');
  const html = documentRef.getElementById('rimChannelFull').innerHTML;
  assert.match(html, /class="rim-cf-admin-panel" hidden/);
  assert.match(html, /106/);
  assert.match(html, /команда: 3/);
  assert.match(html, /data-rim-cf-action=\"invite\"/);
  assert.match(html, /data-rim-cf-action=\"new-post\"/);
  assert.match(html, /data-rim-cf-action=\"discussion\"/);
  const source = fs.readFileSync(new URL('../src/application/channel-feed-controller.js', import.meta.url), 'utf8');
  assert.match(source, /managerPanelMarkup = manager && active === 'management'/);
  controller.dispose();
});

test('channel composer supports image attachment and admin post edit/delete/share actions', () => {
  const source = fs.readFileSync(new URL('../src/application/channel-feed-controller.js', import.meta.url), 'utf8');
  const renderer = fs.readFileSync(new URL('../src/application/channel-publication-renderer.js', import.meta.url), 'utf8');
  assert.match(source, /rimChannelPostMedia/);
  assert.match(source, /storage\.from\('chat-files'\)\.upload/);
  assert.match(renderer, /data-rim-cf-action="edit-post"/);
  assert.match(renderer, /data-rim-cf-action="delete-post"/);
  assert.match(renderer, /data-rim-cf-action="share-post"/);
});

test('channel admin tabs load actual requests and scheduled queue actions', () => {
  const source = fs.readFileSync(new URL('../src/application/channel-feed-controller.js', import.meta.url), 'utf8');
  assert.match(source, /getJoinRequests/);
  assert.match(source, /reviewJoinRequest/);
  assert.match(source, /getScheduledPosts/);
  assert.match(source, /schedulePost/);
  assert.match(source, /publishScheduledPost/);
});


test('ChannelFeedController blocks plaintext reactions in E2E-required private channels', async () => {
  let upserts = 0;
  const notices = [];
  const channel = { id: 'private-e2e', is_public: false };
  const controller = new ChannelFeedController({
    repository: { client: { from: name => { assert.equal(name, 'channel_reactions'); return { upsert: async () => { upserts += 1; return { error: null }; } }; } } },
    getUser: () => ({ id: 'u1' }),
    e2eScopeRepository: { getScope: async () => Ok({ enabled: true }) },
    documentRef: createDocument(),
    windowRef: { currentChannel: channel },
    notify: message => notices.push(message)
  });
  controller.channel = channel;
  await controller.reactToPost('post-1', '👍');
  assert.equal(upserts, 0);
  assert.match(notices.join(' '), /требуется E2E/i);
});

test('private channel publishing requires a verified visibility and E2E scope result', () => {
  const source = fs.readFileSync(new URL('../src/application/channel-feed-controller.js', import.meta.url), 'utf8');
  assert.match(source, /typeof channel\.is_public !== 'boolean'/);
  assert.match(source, /typeof scopeResult\.value\?\.enabled !== 'boolean'/);
});

test('pending private E2E channel hides plaintext media, polls, reactions and comments', async () => {
  const documentRef = createDocument({ persistentQueries: true });
  const controller = new ChannelFeedController({
    repository: {
      getShell: async () => Ok(createShell({
        channel: { is_public: false, e2e_mode: 'pending', owner_id: 'u1' },
        membership: { role: 'admin' },
        role: 'admin',
        posts: [{ id: 'pending-post', author_id: 'u1', body: 'Legacy post', created_at: '2026-01-01T00:00:00Z' }]
      })),
      getEnrichment: async () => Ok({ reactions: [{ post_id: 'pending-post', user_id: 'u1', emoji: '👍' }], votes: [], profileById: {} })
    },
    getUser: () => ({ id: 'u1' }),
    documentRef,
    windowRef: {},
    notify: () => {}
  });
  await controller.open('ch1');
  await new Promise(resolve => setImmediate(resolve));
  const root = documentRef.getElementById('rimChannelFull');
  const html = root.querySelector('.rim-cf-scroll').innerHTML;
  const shellHtml = root.innerHTML;
  assert.match(html, /Завершить настройку E2E/);
  assert.match(shellHtml, /id="rimChannelPostBody"[^>]*disabled/);
  assert.match(shellHtml, /data-rim-cf-action="publish"[^>]*disabled/);
  assert.match(shellHtml, /data-rim-cf-action="choose-media"[^>]*disabled/);
  assert.doesNotMatch(html, /data-rim-cf-action="create-poll"/);
  assert.doesNotMatch(html, /data-rim-cf-action="react"/);
  assert.doesNotMatch(html, /data-rim-cf-action="comments"/);
  controller.dispose();
});

test('private E2E channel subscribes to decrypted local messages and renders them', async () => {
  const documentRef = createDocument();
  const listeners = new Map();
  const windowRef = {
    currentChannel: null,
    addEventListener(name, fn) { listeners.set(name, fn); },
    removeEventListener(name, fn) { if (listeners.get(name) === fn) listeners.delete(name); }
  };
  const controller = new ChannelFeedController({
    repository: {
      getShell: async () => Ok(createShell({ channel: { is_public: false, e2e_mode: 'required' } })),
      getEnrichment: async () => Ok({ reactions: [], votes: [], profileById: {} })
    },
    getUser: () => ({ id: 'u1' }),
    e2eRuntime: { getLocalConversation: async () => [] },
    documentRef,
    windowRef,
    notify: () => {}
  });
  await controller.open('ch1');
  assert.equal(typeof listeners.get('rim:e2e-message'), 'function');
  listeners.get('rim:e2e-message')({ detail: { message: {
    messageId: 'secret-post-1', conversationId: 'ch1', senderId: 'u2', body: 'encrypted text after decrypt', timestamp: 1700000000000
  } } });
  assert.equal(controller.feedState.posts.some(post => post.id === 'secret-post-1' && post._rimE2E === true), true);
  controller.dispose();
  assert.equal(listeners.has('rim:e2e-message'), false);
});


test('ChannelFeedController ignores stale pagination after switching channels and releases the new channel lock', async () => {
  const documentRef = createDocument();
  let resolveFirstPage;
  let olderCalls = 0;
  const repository = {
    postLimit: 30,
    getShell: async channelId => Ok({
      ...createShell({
        channel: { id: channelId, title: channelId },
        posts: [{ id: channelId + '-new', author_id: 'owner-1', body: 'New', created_at: '2026-01-02T00:00:00Z' }]
      }),
      hasMorePosts: true
    }),
    getEnrichment: async () => Ok({ reactions: [], votes: [], profileById: {} }),
    getOlderPosts: async channelId => {
      olderCalls += 1;
      if (olderCalls === 1) {
        return new Promise(resolve => {
          resolveFirstPage = () => resolve(Ok([
            { id: 'stale-ch1-post', author_id: 'owner-1', body: 'Stale', created_at: '2026-01-01T00:00:00Z' }
          ]));
        });
      }
      return Ok([
        { id: 'ch2-older-post', author_id: 'owner-1', body: 'Current', created_at: '2026-01-01T00:00:00Z' }
      ]);
    }
  };
  const controller = new ChannelFeedController({
    repository,
    getUser: () => ({ id: 'u1' }),
    documentRef,
    windowRef: {},
    notify: () => {}
  });

  await controller.open('ch1');
  const staleLoad = controller.loadOlderPosts(null);
  assert.equal(controller.loadingOlderPosts, true);

  await controller.open('ch2');
  assert.equal(controller.loadingOlderPosts, false);
  await controller.loadOlderPosts(null);
  assert.deepEqual(controller.feedState.posts.map(post => post.id), ['ch2-new', 'ch2-older-post']);

  resolveFirstPage();
  await staleLoad;
  assert.equal(controller.feedState.channel.id, 'ch2');
  assert.deepEqual(controller.feedState.posts.map(post => post.id), ['ch2-new', 'ch2-older-post']);
  assert.equal(controller.loadingOlderPosts, false);
  controller.dispose();
});


test('channel composer prevents concurrent duplicate publish requests at the service boundary', async () => {
  let resolveInsert;
  let insertCalls = 0;
  let opened = 0;
  const bridgeCalls = [];
  const input = { value: 'Одна публикация' };
  const mediaInput = { value: '', files: [] };
  const notifications = [];
  const client = {
    functions: { invoke: async (name, options) => { bridgeCalls.push({ name, body: options.body }); return { data: { ok: true, sent: 1 }, error: null }; } },
    from(table) {
      assert.equal(table, 'channel_posts');
      return {
        insert(payload) {
          insertCalls += 1;
          assert.equal(payload.body, 'Одна публикация');
          return {
            select() { return this; },
            single() {
              return new Promise(resolve => { resolveInsert = resolve; });
            }
          };
        }
      };
    }
  };
  const documentRef = {
    getElementById(id) {
      if (id === 'rimChannelPostBody') return input;
      if (id === 'rimChannelPostMedia') return mediaInput;
      return null;
    }
  };
  const windowRef = {
    currentChannel: { id: 'ch1', is_public: true },
    db: client
  };
  const controller = new ChannelFeedController({
    repository: { client },
    getUser: () => ({ id: 'u1' }),
    documentRef,
    windowRef,
    notify: message => notifications.push(message)
  });
  controller.channel = windowRef.currentChannel;
  controller.open = async () => { opened += 1; };

  const first = controller.publishFromComposer();
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(typeof resolveInsert, 'function');
  await controller.publishFromComposer();
  assert.equal(insertCalls, 1);
  assert.ok(notifications.some(message => message.includes('уже выполняется')));

  resolveInsert({ data: { id: 'post-1' }, error: null });
  await first;
  assert.equal(input.value, '');
  assert.equal(insertCalls, 1);
  assert.equal(opened, 1);
  await Promise.resolve();
  assert.deepEqual(bridgeCalls, [
    { name: 'rim-push', body: { action: 'send_channel_post', post_id: 'post-1' } },
    { name: 'telegram-channel-bridge', body: { action: 'publish_rim_post', post_id: 'post-1' } }
  ]);
  assert.equal(controller.publishingPost, false);
  controller.dispose();
});


test('stale E2E startup cannot replace a channel opened while startup was pending', async () => {
  const documentRef = createDocument();
  let resolveStartup;
  const first = createShell({ channel: { id: 'ch1', e2e_mode: 'required' } });
  const second = createShell({ channel: { id: 'ch2', e2e_mode: 'disabled', title: 'Second channel' } });
  const repository = {
    getShell: async id => Ok(id === 'ch1' ? first : second),
    getEnrichment: async () => Ok({ reactions: [], votes: [], profileById: {} })
  };
  const windowRef = { currentChannel: null };
  const controller = new ChannelFeedController({
    repository, getUser: () => ({ id: 'u1' }), documentRef, windowRef,
    e2eRuntime: { startIncoming: () => new Promise(resolve => { resolveStartup = resolve; }) },
    notify: () => {}
  });
  const staleOpen = controller.open('ch1');
  await Promise.resolve();
  await controller.open('ch2');
  resolveStartup();
  await staleOpen;
  assert.equal(windowRef.currentChannel.id, 'ch2');
  assert.equal(controller.feedState.channel.id, 'ch2');
});


test('channel moderators cannot publish or access owner/admin management controls', async () => {
  const documentRef = createDocument();
  const shell = createShell({ membership: { role: 'moderator' } });
  const repository = {
    getShell: async () => Ok(shell),
    getEnrichment: async () => Ok({ reactions: [], votes: [], profileById: {} })
  };
  const controller = new ChannelFeedController({
    repository,
    getUser: () => ({ id: 'u1' }),
    documentRef,
    windowRef: {},
    notify: () => {}
  });

  await controller.open('ch1');
  assert.equal(controller.feedState.manager, false);
  assert.equal(controller.feedState.canPost, false);
  controller.dispose();
});

test('subscribers do not receive the channel publishing composer', async () => {
  const documentRef = createDocument();
  const shell = createShell({ membership: { role: 'subscriber' } });
  const repository = {
    getShell: async () => Ok(shell),
    getEnrichment: async () => Ok({ reactions: [], votes: [], profileById: {} })
  };
  const controller = new ChannelFeedController({
    repository,
    getUser: () => ({ id: 'u1' }),
    documentRef,
    windowRef: {},
    notify: () => {}
  });

  await controller.open('ch1');
  assert.equal(controller.feedState.manager, false);
  assert.equal(controller.feedState.canPost, false);
  controller.dispose();
});


test('channel feed renders Telegram videos and animated sticker downloads safely', async () => {
  const documentRef = createDocument({ persistentQueries: true });
  const shell = createShell({ posts: [{
    id: 'p-media', author_id: 'owner-1', body: 'Видео и стикер',
    created_at: '2026-01-05T00:00:00Z',
    media_items: [
      { kind: 'video', mime_type: 'video/mp4', media_url: 'https://cdn.example.com/clip.mp4', file_name: 'clip.mp4' },
      { kind: 'sticker', mime_type: 'application/octet-stream', media_url: 'https://cdn.example.com/sticker.tgs', file_name: 'sticker.tgs', emoji: '✨', is_animated: true }
    ]
  }] });
  const controller = new ChannelFeedController({
    repository: {
      getShell: async () => Ok(shell),
      getEnrichment: async () => Ok({ reactions: [], votes: [], profileById: {} })
    },
    getUser: () => ({ id: 'u1' }), documentRef, windowRef: {}, notify: () => {}
  });
  await controller.open('ch1');
  const html = documentRef.getElementById('rimChannelFull').querySelector('.rim-cf-scroll').innerHTML;
  assert.match(html, /<video/);
  assert.match(html, /clip\.mp4/);
  assert.match(html, /sticker\.tgs/);
  assert.match(html, /✨/);
  controller.dispose();
});


test('channel shell keeps mirrored media visible when enrichment fails', async () => {
  const documentRef = createDocument();
  const shell = createShell({ posts: [{
    id: 'p-fallback-media', author_id: 'owner-1', body: 'Fallback media',
    created_at: '2026-01-06T00:00:00Z',
    media_items: [{ kind: 'video', mime_type: 'video/mp4', media_url: 'https://cdn.example.com/fallback.mp4', file_name: 'fallback.mp4' }]
  }] });
  const controller = new ChannelFeedController({
    repository: {
      getShell: async () => Ok(shell),
      getEnrichment: async () => Err(new Error('enrichment unavailable'))
    },
    getUser: () => ({ id: 'u1' }), documentRef, windowRef: {}, notify: () => {}
  });
  await controller.open('ch1');
  const html = documentRef.getElementById('rimChannelFull').innerHTML;
  assert.match(html, /fallback\.mp4/);
  assert.match(html, /<video/);
  controller.dispose();
});


test('channel feed controller requires its injected repository client', async () => {
  const source = fs.readFileSync(new URL('../src/application/channel-feed-controller.js', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /__RIM_LEGACY_CONTEXT|window\?\.db|this\.window\?\.db/);
  assert.match(source, /this\.repository\?\.client/);
});


test('channel feed groups posts by date and exposes expanded reactions and post actions', async () => {
  const documentRef = createDocument({ persistentQueries: true });
  const shell = createShell({ posts: [
    { id: 'post-a', author_id: 'owner-1', body: 'First day', created_at: '2026-01-05T08:15:00Z' },
    { id: 'post-b', author_id: 'owner-1', body: 'Second day', created_at: '2026-01-06T09:30:00Z' }
  ] });
  const controller = new ChannelFeedController({
    repository: { getShell: async () => Ok(shell), getEnrichment: async () => Ok({ reactions: [], votes: [], profileById: {} }) },
    getUser: () => ({ id: 'u1' }), documentRef, windowRef: {}, notify: () => {}
  });
  await controller.open('ch1');
  const html = documentRef.getElementById('rimChannelFull').querySelector('.rim-cf-scroll').innerHTML;
  assert.equal((html.match(/rim-cf-date-separator/g) || []).length, 2);
  assert.match(html, /data-rim-cf-action="toggle-reactions"/);
  assert.match(html, /data-rim-emoji-search/);
  assert.match(html, /data-rim-cf-action="emoji-category"/);
  assert.match(html, /data-category="hearts"/);
  assert.match(html, /Найти эмодзи или название/);
  assert.match(html, /data-rim-cf-action="post-menu"/);
  assert.match(html, /data-rim-cf-action="copy-post"/);
  assert.match(html, /data-rim-cf-action="forward-post"/);
  assert.match(html, /08:15|09:30/);
  assert.equal((html.match(/data-rim-cf-action="react"/g) || []).length, 0);
  assert.match(html, /class="rim-cf-reaction-more reaction btn-icon"/);
  assert.match(html, /<div class="rim-cf-emoji-grid"><\/div>/);
  controller.dispose();
});


test('channel administrators receive scoped controls but not owner-only settings', async () => {
  const documentRef = createDocument();
  const shell = createShell({ channel: { owner_id: 'owner-1' }, membership: { role: 'admin' } });
  const controller = new ChannelFeedController({
    repository: { getShell: async () => Ok(shell), getEnrichment: async () => Ok({ reactions: [], votes: [], profileById: {} }) },
    getUser: () => ({ id: 'u1' }), documentRef, windowRef: {}, notify: () => {}
  });
  await controller.open('ch1');
  const html = documentRef.getElementById('rimChannelFull').innerHTML;
  assert.equal(controller.feedState.manager, true);
  assert.equal(controller.feedState.isOwner, false);
  assert.match(html, /Панель администратора/);
  assert.match(html, /class="rim-cf-admin-panel" hidden/);
  assert.doesNotMatch(html, /data-rim-cf-action="settings"/);
  const source = fs.readFileSync(new URL('../src/application/channel-feed-controller.js', import.meta.url), 'utf8');
  assert.match(source, /managerPanelMarkup = manager && active === 'management'/);
  assert.match(source, /data-rim-cf-action=\"telegram-bridge-settings\"/);
  assert.doesNotMatch(html, /data-rim-cf-action="settings"/);
  controller.dispose();
});


test('channel media posts render an accessible viewer and gallery navigation', async () => {
  const documentRef = createDocument({ persistentQueries: true });
  const shell = createShell({ posts: [
    { id: 'media-a', author_id: 'owner-1', body: 'Фото', created_at: '2026-01-05T08:15:00Z', media_items: [
      { kind: 'photo', mime_type: 'image/jpeg', media_url: 'https://cdn.example.test/a.jpg', file_name: 'a.jpg' },
      { kind: 'photo', mime_type: 'image/jpeg', media_url: 'https://cdn.example.test/b.jpg', file_name: 'b.jpg' },
      { kind: 'video', mime_type: 'video/mp4', media_url: 'https://cdn.example.test/c.mp4', file_name: 'c.mp4' }
    ] }
  ] });
  const controller = new ChannelFeedController({
    repository: { getShell: async () => Ok(shell), getEnrichment: async () => Ok({ reactions: [], votes: [], profileById: {} }) },
    getUser: () => ({ id: 'u1' }), documentRef, windowRef: { addEventListener() {}, removeEventListener() {} }, notify: () => {}
  });
  await controller.open('ch1');
  const html = documentRef.getElementById('rimChannelFull').innerHTML;
  assert.equal((html.match(/data-rim-cf-action="open-media"/g) || []).length, 3);
  assert.match(html, /class="rim-cf-lightbox" hidden/);
  assert.match(html, /aria-modal="true"/);
  assert.match(html, /class="rim-cf-lightbox-video" controls playsinline/);
  assert.match(html, /data-media-type="video"/);
  assert.match(html, /data-rim-cf-action="media-prev"/);
  assert.match(html, /data-rim-cf-action="media-next"/);
  assert.match(html, /data-rim-cf-action="close-media"/);
  assert.match(html, /cdn\.example\.test\/a\.jpg/);
  controller.dispose();
});


test('channel post forwarding sends the post text and canonical link to the selected chat', async () => {
  const baseDocument = createDocument({ persistentQueries: true });
  const listeners = new Set();
  const modalRoot = {
    addEventListener(type, handler) { if (type === 'click') listeners.add(handler); },
    removeEventListener(type, handler) { listeners.delete(handler); },
    contains(node) { return node === targetButton; }
  };
  const documentRef = Object.create(baseDocument);
  documentRef.getElementById = id => id === 'modalRoot' ? modalRoot : baseDocument.getElementById(id);
  documentRef.createTextNode = value => ({ textContent: value });
  const shell = createShell({ posts: [
    { id: 'forward-post-1', author_id: 'owner-1', body: 'Важное объявление', created_at: '2026-01-05T08:15:00Z', media_items: [{ kind: 'photo', media_url: 'https://cdn.example.test/photo.jpg' }] }
  ] });
  let modalHtml = '';
  let forwarded = null;
  let closed = false;
  const target = { id: 'target-group', type: 'group', title: 'Обсуждение', is_private: false };
  const targetButton = {
    disabled: false,
    dataset: { rimCfForwardTarget: target.id },
    querySelector: () => ({ replaceChildren() {} })
  };
  const windowRef = {
    addEventListener() {}, removeEventListener() {},
    location: { origin: 'https://rim.example.test' },
    showModal(html) { modalHtml = html; },
    closeModal() { closed = true; },
    rimGetConversations: () => [target],
    rimSendTextToConversation: async (body, conversation) => { forwarded = { body, conversation }; return Ok({ id: 'sent-1' }); }
  };
  const controller = new ChannelFeedController({
    repository: { getShell: async () => Ok(shell), getEnrichment: async () => Ok({ reactions: [], votes: [], profileById: {} }) },
    getUser: () => ({ id: 'u1' }), documentRef, windowRef, notify: () => {}
  });
  await controller.open('ch1');
  await controller.forwardPost('forward-post-1');
  assert.match(modalHtml, /Переслать публикацию/);
  assert.match(modalHtml, /Фото и видео останутся в канале/);
  const handlers = [...listeners];
  assert.equal(handlers.length, 2);
  const clickEvent = { target: { closest: selector => selector === '[data-rim-cf-forward-target]' ? targetButton : null } };
  for (const handler of handlers) await handler(clickEvent);
  assert.equal(forwarded.conversation.id, 'target-group');
  assert.match(forwarded.body, /Важное объявление/);
  assert.match(forwarded.body, /https:\/\/rim\.example\.test\/\?channel=ch1&post=forward-post-1/);
  assert.match(forwarded.body, /В публикации есть медиа/);
  assert.equal(closed, true);
  assert.equal(listeners.size, 0);
  controller.dispose();
});

test('channel comment swipe recognises leftward reply gesture without confusing vertical scroll', () => {
  assert.equal(isCommentSwipeReplyGesture({ x: 190, y: 80 }, { x: 110, y: 92 }), true);
  assert.equal(isCommentSwipeReplyGesture({ x: 190, y: 80 }, { x: 110, y: 190 }), false);
  assert.equal(isCommentSwipeReplyGesture({ x: 190, y: 80 }, { x: 150, y: 82 }), false);
  assert.equal(isCommentSwipeReplyGesture(null, { x: 0, y: 0 }), false);

  for (const [start, end] of [
    [{ x: null, y: 80 }, { x: 0, y: 80 }],
    [{ x: '190', y: 80 }, { x: 0, y: 80 }],
    [{ x: 190, y: NaN }, { x: 0, y: 80 }],
    [{ x: 190, y: 80 }, { x: Infinity, y: 80 }],
    [{ x: [], y: 80 }, { x: 0, y: 80 }]
  ]) {
    assert.equal(isCommentSwipeReplyGesture(start, end), false);
  }
  for (const threshold of [0, -56, NaN, Infinity, '56']) {
    assert.equal(isCommentSwipeReplyGesture({ x: 190, y: 80 }, { x: 0, y: 80 }, threshold), false);
  }
});

test('channel comment reply migration enforces same-post references and prevents cycles', () => {
  assert.match(commentReplyMigration, /reply_to_comment_id uuid/i);
  assert.match(commentReplyMigration, /channel_comment_reply_must_target_same_post/i);
  assert.match(commentReplyMigration, /channel_comment_cannot_reply_to_self/i);
  assert.match(commentReplyMigration, /channel_comment_reply_cycle_not_allowed/i);
  assert.match(commentReplyMigration, /with recursive parent_chain/i);
  assert.match(commentReplyMigration, /before insert or update of reply_to_comment_id, post_id/i);
});

test('channel comment swipe binds pointerdown and pointerup to the same pointer', async () => {
  const source = await fs.promises.readFile(new URL('../src/application/channel-feed-controller.js', import.meta.url), 'utf8');
  assert.match(source, /pointerId: event\.pointerId, comment/);
  assert.match(source, /start\.pointerId != null && event\.pointerId !== start\.pointerId/);
});

test('channel media URL validation rejects executable and ambiguous schemes', () => {
  assert.equal(sanitizeChannelMediaUrl('https://cdn.example.test/media/photo.webp'), 'https://cdn.example.test/media/photo.webp');
  assert.equal(sanitizeChannelMediaUrl('http://localhost:54321/storage/object'), 'http://localhost:54321/storage/object');
  assert.equal(sanitizeChannelMediaUrl('http://media.example.test/object'), '');
  assert.equal(sanitizeChannelMediaUrl('https://media.example.test/object'), 'https://media.example.test/object');
  assert.equal(sanitizeChannelMediaUrl('/storage/channel/photo.webp'), '/storage/channel/photo.webp');
  for (const unsafe of [
    'javascript:alert(1)',
    'data:text/html,<script>alert(1)</script>',
    'vbscript:msgbox(1)',
    '//attacker.example/media',
    'https://user:password@example.test/media',
    '/\\\\attacker.example/media',
    'https://example.test/\\\\attacker.example'
  ]) {
    assert.equal(sanitizeChannelMediaUrl(unsafe), '', `Expected unsafe media URL to be rejected: ${unsafe}`);
  }
  assert.equal(sanitizeChannelMediaUrl('https://example.test/\u0000media'), '');
});

test('channel feed media rendering and viewer sanitize media URLs at their boundaries', () => {
  const source = fs.readFileSync(new URL('../src/application/channel-feed-controller.js', import.meta.url), 'utf8');
  const renderer = fs.readFileSync(new URL('../src/application/channel-media-renderer.js', import.meta.url), 'utf8');
  assert.match(renderer, /function isRecord\(value\)/);
  assert.match(renderer, /const media = isRecord\(item\) \? item : null/);
  assert.match(renderer, /const url = sanitizeChannelMediaUrl\(media\?\.media_url\)/);
  assert.match(source, /sanitizeChannelMediaUrl\(node\.currentSrc/);
  assert.match(source, /const source = sanitizeChannelMediaUrl\(url\)/);
  assert.match(source, /this\.mediaViewerItems = items\.length \? items/);
});


test('channel shell starts E2E relay after first feed paint instead of blocking posts', () => {
  const source = fs.readFileSync(new URL('../src/application/channel-feed-controller.js', import.meta.url), 'utf8');
  const start = source.indexOf('const startE2EAfterFirstPaint');
  const bind = source.indexOf('this.#bindRoot(full);', start);
  const relay = source.indexOf('void Promise.resolve(this.e2eRuntime.startIncoming())', bind);
  assert.ok(start >= 0 && bind > start && relay > bind);
  assert.doesNotMatch(source.slice(start, bind), /await this\.e2eRuntime\.startIncoming/);
});


test('channel feed renews an expired signed media URL and rerenders the attachment', async () => {
  const documentRef = createDocument();
  let signingCalls = 0;
  const post = {
    id: 'media-post',
    author_id: 'owner-1',
    body: 'Media survives expired URL',
    created_at: '2026-01-01T00:00:00Z',
    media_items: [{ kind: 'photo', mime_type: 'image/jpeg', path: 'u1/ch1/photo.jpg', media_url: '' }]
  };
  const repository = {
    getShell: async () => Ok(createShell({ posts: [post] })),
    signPosts: async posts => {
      signingCalls += 1;
      for (const item of posts) {
        item.media_items = (item.media_items || []).map(media => ({
          ...media,
          media_url: 'https://cdn.example.test/refreshed-' + signingCalls + '.jpg'
        }));
      }
      return Ok(posts);
    },
    getEnrichment: async () => Ok({ reactions: [], votes: [], profileById: {} })
  };
  const controller = new ChannelFeedController({
    repository,
    getUser: () => ({ id: 'u1' }),
    documentRef,
    windowRef: {},
    notify: () => {}
  });
  await controller.open('ch1');
  const mediaContainer = { innerHTML: '', isConnected: true };
  const refreshed = await controller.refreshPostMedia('media-post', mediaContainer);
  assert.equal(refreshed, true);
  assert.match(mediaContainer.innerHTML, /refreshed-/);
  assert.match(mediaContainer.innerHTML, /rim-cf-image-open/);
  assert.ok(signingCalls >= 1);
  controller.dispose();
});

test('channel feed bounds repeated signed media URL refresh attempts', async () => {
  const documentRef = createDocument();
  const post = { id: 'broken-media', body: 'post', media_items: [{ kind: 'photo', path: 'missing' }] };
  let calls = 0;
  const controller = new ChannelFeedController({
    repository: {
      getShell: async () => Ok(createShell({ posts: [post] })),
      signPosts: async () => { calls += 1; return Err(new Error('storage unavailable')); },
      getEnrichment: async () => Ok({ reactions: [], votes: [], profileById: {} })
    },
    getUser: () => ({ id: 'u1' }),
    documentRef,
    windowRef: {},
    notify: () => {}
  });
  await controller.open('ch1');
  const mediaContainer = { innerHTML: '', isConnected: true };
  assert.equal(await controller.refreshPostMedia('broken-media', mediaContainer), false);
  assert.equal(await controller.refreshPostMedia('broken-media', mediaContainer), false);
  assert.equal(await controller.refreshPostMedia('broken-media', mediaContainer), false);
  // One initial signing attempt runs after the first paint; the controller
  // then allows exactly two bounded refresh attempts for the expired URL.
  assert.equal(calls, 3);
  assert.equal(await controller.refreshPostMedia('broken-media', mediaContainer), false);
  assert.equal(calls, 3);
  assert.match(mediaContainer.innerHTML, /Вложение временно недоступно/);
  controller.dispose();
});


test('channel reactions abort when the active channel changes during the privacy check', async () => {
  let upserts = 0;
  const notifications = [];
  const channel = { id: 'channel-1', is_public: true };
  const state = { channel, posts: [] };
  const controller = new ChannelFeedController({
    repository: {
      client: {
        from(table) {
          assert.equal(table, 'channel_reactions');
          return {
            upsert: async () => {
              upserts += 1;
              return { error: null };
            }
          };
        }
      }
    },
    getUser: () => ({ id: 'user-1' }),
    documentRef: createDocument(),
    windowRef: {},
    notify: message => notifications.push(message)
  });
  controller.feedState = state;
  controller.channel = channel;
  controller.activeChannelId = channel.id;

  const pending = controller.reactToPost('post-1', '👍');
  controller.activeChannelId = 'channel-2';
  await pending;

  assert.equal(upserts, 0, 'reaction must not be written to a channel that is no longer active');
  assert.ok(notifications.some(message => /канал изменился/i.test(message)));
  controller.dispose();
});


test('scheduled channel mutations abort before writing when the active channel changes during E2E preflight', async () => {
  let scheduleCalls = 0;
  let publishCalls = 0;
  const notifications = [];
  const channel = { id: 'channel-1', is_public: true };
  const state = { channel, manager: true, userId: 'user-1', posts: [], scheduledLoaded: false };
  const controller = new ChannelFeedController({
    repository: {
      schedulePost: async () => { scheduleCalls += 1; return Ok({ id: 'scheduled-1' }); },
      publishScheduledPost: async () => { publishCalls += 1; return Ok(true); }
    },
    getUser: () => ({ id: 'user-1' }),
    documentRef: createDocument(),
    windowRef: {},
    notify: message => notifications.push(message)
  });
  controller.feedState = state;
  controller.channel = channel;
  controller.activeChannelId = channel.id;

  const originalFormData = globalThis.FormData;
  globalThis.FormData = class {
    get() { return 'unused'; }
  };
  try {
    const scheduling = controller.scheduleFromForm({});
    controller.activeChannelId = 'channel-2';
    await scheduling;

    controller.activeChannelId = channel.id;
    const publishing = controller.publishScheduledPost('scheduled-1');
    controller.activeChannelId = 'channel-2';
    await publishing;
  } finally {
    globalThis.FormData = originalFormData;
  }

  assert.equal(scheduleCalls, 0);
  assert.equal(publishCalls, 0);
  assert.equal(notifications.filter(message => /канал изменился/i.test(message)).length, 2);
  controller.dispose();
});

test('schedule creation rolls back its row when the active channel changes during the write', async () => {
  let resolveSchedule;
  let resolveStarted;
  let cancelledId = null;
  const started = new Promise(resolve => { resolveStarted = resolve; });
  const scheduleResult = new Promise(resolve => { resolveSchedule = resolve; });
  const channel = { id: 'channel-1', is_public: true };
  const state = { channel, manager: true, userId: 'user-1', posts: [], scheduledLoaded: false };
  const controller = new ChannelFeedController({
    repository: {
      schedulePost: () => {
        resolveStarted();
        return scheduleResult;
      },
      cancelScheduledPost: async id => { cancelledId = id; return Ok(true); }
    },
    getUser: () => ({ id: 'user-1' }),
    documentRef: createDocument(),
    windowRef: {},
    notify: () => {}
  });
  controller.feedState = state;
  controller.channel = channel;
  controller.activeChannelId = channel.id;

  const originalFormData = globalThis.FormData;
  globalThis.FormData = class {
    get(name) { return name === 'body' ? 'Плановая публикация' : '2026-12-28T10:00'; }
  };
  try {
    const scheduling = controller.scheduleFromForm({ reset() {} });
    await started;
    controller.activeChannelId = 'channel-2';
    resolveSchedule(Ok({ id: 'scheduled-1' }));
    await scheduling;
  } finally {
    globalThis.FormData = originalFormData;
  }

  assert.equal(cancelledId, 'scheduled-1');
  controller.dispose();
});

test('scheduled publish audit stays bound to its original channel after navigation', async () => {
  let resolvePublish;
  let resolveStarted;
  const started = new Promise(resolve => { resolveStarted = resolve; });
  const publishResult = new Promise(resolve => { resolvePublish = resolve; });
  const auditCalls = [];
  let refreshCalls = 0;
  const channel = { id: 'channel-1', is_public: true };
  const state = { channel, manager: true, userId: 'user-1', posts: [], scheduledLoaded: false, auditLoaded: false };
  const controller = new ChannelFeedController({
    repository: {
      publishScheduledPost: () => {
        resolveStarted();
        return publishResult;
      },
      logAdminAction: async (...args) => { auditCalls.push(args); return Ok(true); },
      getScheduledPosts: async () => { refreshCalls += 1; return Ok([]); }
    },
    getUser: () => ({ id: 'user-1' }),
    documentRef: createDocument(),
    windowRef: {},
    notify: () => {}
  });
  controller.feedState = state;
  controller.channel = channel;
  controller.activeChannelId = channel.id;

  const publishing = controller.publishScheduledPost('scheduled-1');
  await started;
  controller.activeChannelId = 'channel-2';
  resolvePublish(Ok(true));
  await publishing;

  assert.equal(auditCalls.length, 1);
  assert.equal(auditCalls[0][0], 'channel-1');
  assert.equal(refreshCalls, 0, 'a stale channel view must not be refreshed');
  controller.dispose();
});


test('channel reactions update the visible post immediately after the database write', async () => {
  const user = { id: 'user-1' };
  let saved = null;
  const scroll = { innerHTML: '' };
  const state = {
    channel: { id: 'channel-1', title: 'Канал', is_public: true },
    posts: [{ id: 'post-1', author_id: 'user-2', body: 'Публикация', created_at: '2027-01-02T09:00:00Z' }],
    polls: [], votes: [], profileById: {}, reactions: [],
    userId: user.id, joined: true, manager: false, isOwner: false, canPost: false,
    activeTab: 'posts', hasMorePosts: false, pinnedPosts: [], memberCount: 2, managerCount: 0,
    profileDetails: {}, assets: { media: [], links: [] }
  };
  const controller = new ChannelFeedController({
    getUser: () => user,
    repository: {
      client: {
        from(table) {
          assert.equal(table, 'channel_reactions');
          return { upsert: async row => { saved = row; return { error: null }; } };
        }
      }
    },
    documentRef: createDocument(),
    windowRef: {},
    notify: () => {}
  });
  controller.feedState = state;
  controller.activeChannelId = 'channel-1';
  controller.boundRoot = { querySelector: selector => selector === '.rim-cf-scroll' ? scroll : null };
  await controller.reactToPost('post-1', '🔥');
  assert.deepEqual(saved, { post_id: 'post-1', user_id: 'user-1', emoji: '🔥' });
  assert.deepEqual(state.reactions, [{ post_id: 'post-1', user_id: 'user-1', emoji: '🔥' }]);
  assert.match(scroll.innerHTML, /class="rim-cf-reaction reaction active"/);
  assert.match(scroll.innerHTML, /🔥/);
  controller.dispose();
});
