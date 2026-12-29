import test from 'node:test';
import assert from 'node:assert/strict';
import { ChannelFeedRepository } from '../src/infrastructure/supabase/channel-feed-repository.js';

function createClient({
  channel = null,
  membership = null,
  posts = [],
  polls = [],
  reactions = [],
  votes = [],
  joinRequests = [],
  adminActions = [],
  scheduledPosts = [],
  profiles = [],
  comments = [],
  failTable = null,
  throwTable = null,
  signedUrl = null
} = {}) {
  const calls = [];
  const rpcCalls = [];
  return {
    calls,
    rpcCalls,
    async rpc(name, args) { rpcCalls.push({ name, args }); return { data: true, error: null }; },
    storage: {
      from() {
        return {
          createSignedUrl() {
            return Promise.resolve({ data: signedUrl ? { signedUrl } : null, error: null });
          },
          createSignedUrls(paths) {
            return Promise.resolve({ data: (paths || []).map(path => ({ path, signedUrl: signedUrl || `https://example.com/${path}` })), error: null });
          }
        };
      }
    },
    from(table) {
      if (table === throwTable) throw new Error(`${table} rejected`);
      const state = { table, filters: [], orders: [], inFilters: [] };
      const query = {
        select(columns) { state.columns = columns; return this; },
        eq(column, value) { state.filters.push([column, value]); return this; },
        in(column, values) { state.inFilters.push([column, values]); return this; },
        ilike(column, pattern) { state.ilike = [column, pattern]; return this; },
        or(value) { state.or = value; return this; },
        order(column, options) { state.orders.push([column, options]); return this; },
        limit(value) { state.limit = value; return this; },
        maybeSingle() { state.maybeSingle = true; return this; },
        then(resolve, reject) {
          calls.push(state);
          if (table === failTable) {
            return Promise.resolve({ data: null, error: new Error(`${table} failed`) }).then(resolve, reject);
          }
          const map = {
            channels: channel,
            channel_members: membership,
            channel_posts: posts,
            channel_polls: polls,
            channel_reactions: reactions,
            channel_poll_votes: votes,
            channel_join_requests: joinRequests,
            channel_admin_action_log: adminActions,
            channel_scheduled_posts: scheduledPosts,
            profiles,
            channel_post_comments: comments
          };
          const data = map[table];
          return Promise.resolve({ data, error: null }).then(resolve, reject);
        }
      };
      return query;
    }
  };
}

test('channel shell loads narrow columns and bounded posts/polls', async () => {
  const client = createClient({
    channel: {
      id: 'ch1',
      title: 'Новости',
      description: 'd',
      username: 'news',
      is_public: true,
      owner_id: 'o1',
      avatar_path: 'a/b.jpg'
    },
    membership: { role: 'member' },
    posts: [{ id: 'p1', author_id: 'o1', body: 'hello', created_at: '2026-01-01' }],
    polls: [{ id: 'poll1', question: 'Q?', options: ['a', 'b'], is_closed: false }],
    signedUrl: 'https://example.com/avatar'
  });

  const result = await new ChannelFeedRepository(client).getShell('ch1', 'u1');
  assert.equal(result.ok, true);
  assert.equal(result.value.channel.id, 'ch1');
  assert.equal(result.value.joined, true);
  assert.equal(result.value.posts.length, 1);
  assert.equal(result.value.avatarUrl, 'https://example.com/avatar');

  const channelCall = client.calls.find(call => call.table === 'channels');
  const postsCall = client.calls.find(call => call.table === 'channel_posts');
  const pollsCall = client.calls.find(call => call.table === 'channel_polls');
  assert.match(channelCall.columns, /id,title,description/);
  assert.match(channelCall.columns, /e2e_mode/);
  assert.match(channelCall.columns, /e2e_epoch/);
  assert.equal(postsCall.limit, 30);
  assert.equal(pollsCall.limit, 20);
  assert.deepEqual(postsCall.orders, [['created_at', { ascending: false }], ['id', { ascending: false }]]);
  const managerCountCall = client.calls.find(call => call.table === 'channel_members' && call.inFilters.length);
  assert.deepEqual(managerCountCall.inFilters, [['role', ['admin', 'moderator']]]);
});

test('channel enrichment loads reactions, votes and author profiles', async () => {
  const client = createClient({
    reactions: [{ post_id: 'p1', user_id: 'u1', emoji: '👍' }],
    votes: [{ poll_id: 'poll1', user_id: 'u1', option_index: 0 }],
    profiles: [{ id: 'o1', username: 'owner', display_name: 'Owner' }]
  });

  const result = await new ChannelFeedRepository(client).getEnrichment({
    postIds: ['p1'],
    pollIds: ['poll1'],
    authorIds: ['o1']
  });
  assert.equal(result.ok, true);
  assert.equal(result.value.reactions.length, 1);
  assert.equal(result.value.profileById.o1.username, 'owner');
});

test('channel comments are bounded and include author profiles', async () => {
  const client = createClient({
    comments: [{ id: 'c1', post_id: 'p1', author_id: 'u2', body: 'hi', created_at: '2026-01-02' }],
    profiles: [{ id: 'u2', username: 'reader', display_name: 'Reader' }]
  });
  const result = await new ChannelFeedRepository(client).getComments('p1');
  assert.equal(result.ok, true);
  assert.equal(result.value.comments.length, 1);
  assert.equal(result.value.profileById.u2.username, 'reader');
  const commentsCall = client.calls.find(call => call.table === 'channel_post_comments');
  assert.equal(commentsCall.limit, 100);
});

test('channel shell fails closed without ids', async () => {
  const client = createClient();
  const a = await new ChannelFeedRepository(client).getShell('', 'u1');
  const b = await new ChannelFeedRepository(client).getShell('ch1', null);
  assert.equal(a.ok, false);
  assert.equal(b.ok, false);
  assert.equal(client.calls.length, 0);
});

test('channel shell propagates missing channel', async () => {
  const client = createClient({ channel: null });
  const result = await new ChannelFeedRepository(client).getShell('missing', 'u1');
  assert.equal(result.ok, false);
  assert.match(String(result.error.message), /Канал не найден/);
});


test('older channel posts use a stable timestamp plus UUID cursor', async () => {
  const client = createClient({ posts: [{ id: 'p0', channel_id: 'ch1', author_id: 'o1', body: 'older' }] });
  const result = await new ChannelFeedRepository(client).getOlderPosts('ch1', {
    created_at: '2026-01-01T00:00:00Z',
    id: '00000000-0000-4000-8000-000000000001'
  });
  assert.equal(result.ok, true);
  assert.equal(result.value[0].id, 'p0');
  const call = client.calls.find(item => item.table === 'channel_posts');
  assert.match(call.or, /created_at\.lt\./);
  assert.deepEqual(call.orders, [['created_at', { ascending: false }], ['id', { ascending: false }]]);
  assert.equal(call.limit, 30);
});

test('older channel post query rejects malformed cursors before touching the client', async () => {
  const client = createClient();
  const result = await new ChannelFeedRepository(client).getOlderPosts('ch1', { created_at: 'bad', id: 'not-a-uuid' });
  assert.equal(result.ok, false);
  assert.equal(client.calls.length, 0);
});


test('channel pin action uses the server-authorized RPC', async () => {
  const client = createClient();
  const result = await new ChannelFeedRepository(client).pinPost('post-1', true);
  assert.equal(result.ok, true);
  assert.deepEqual(client.rpcCalls, [{ name: 'rim_channel_pin_post', args: { p_post_id: 'post-1', p_pinned: true } }]);
});


test('channel assets gallery signs media from the existing chat-files bucket and extracts links', async () => {
  const client = createClient({
    posts: [
      { id: 'p1', body: 'Read https://example.com/story', image_path: 'channel/photo.jpg', created_at: '2026-01-01' },
      { id: 'p2', body: 'No media', image_path: null, created_at: '2026-01-02' }
    ],
    signedUrl: 'https://cdn.example.com/photo.jpg'
  });
  const result = await new ChannelFeedRepository(client).getChannelAssets('ch1');
  assert.equal(result.ok, true);
  assert.equal(result.value.media.length, 1);
  assert.equal(result.value.media[0].media_url, 'https://cdn.example.com/photo.jpg');
  assert.equal(result.value.links[0].url, 'https://example.com/story');
  assert.equal(result.value.links[0].postId, 'p1');
});

test('channel profile details preserve empty defaults when analytics tables return no rows', async () => {
  const client = createClient();
  const result = await new ChannelFeedRepository(client).getProfileDetails('ch1');
  assert.equal(result.ok, true);
  assert.deepEqual(result.value.dailyStats, []);
  assert.equal(result.value.scheduledCount, 0);
  assert.equal(result.value.pendingCount, 0);
  assert.equal(result.value.inviteCount, 0);
  assert.equal(result.value.restrictedCount, 0);
});

test('channel admin roster joins bounded member rows with profile data', async () => {
  const client = createClient({
    membership: [{ user_id: 'u1', role: 'admin', joined_at: '2026-01-01' }],
    profiles: [{ id: 'u1', username: 'owner', display_name: 'Owner' }]
  });
  const result = await new ChannelFeedRepository(client).getAdminRoster('ch1');
  assert.equal(result.ok, true);
  assert.equal(result.value[0].profile.display_name, 'Owner');
  assert.equal(result.value[0].role, 'admin');
});

test('channel join request decisions use an atomic server-side RPC', async () => {
  const client = createClient();
  const result = await new ChannelFeedRepository(client).reviewJoinRequest('request-1', 'approved');
  assert.equal(result.ok, true);
  assert.deepEqual(client.rpcCalls, [{
    name: 'rim_channel_review_join_request',
    args: { p_request_id: 'request-1', p_decision: 'approved' }
  }]);
});

test('scheduled channel publication uses a single atomic server-side RPC', async () => {
  const client = createClient();
  const result = await new ChannelFeedRepository(client).publishScheduledPost('scheduled-1');
  assert.equal(result.ok, true);
  assert.deepEqual(client.rpcCalls, [{
    name: 'rim_channel_publish_scheduled',
    args: { p_scheduled_id: 'scheduled-1' }
  }]);
});


test('older channel posts receive signed media URLs just like the initial page', async () => {
  const client = createClient({
    posts: [{
      id: 'older-with-image',
      channel_id: 'ch1',
      author_id: 'o1',
      body: 'Older media',
      image_path: 'channels/ch1/older.jpg',
      created_at: '2025-12-31T23:59:00Z'
    }],
    signedUrl: 'https://example.com/signed-older-image'
  });
  const result = await new ChannelFeedRepository(client).getOlderPosts('ch1', {
    created_at: '2026-01-01T00:00:00Z',
    id: '00000000-0000-4000-8000-000000000001'
  });

  assert.equal(result.ok, true);
  assert.equal(result.value[0].image_url, 'https://example.com/signed-older-image');
});


test('channel feed signs every Telegram media attachment and keeps legacy image URLs', async () => {
  const client = createClient({
    channel: { id: 'ch1', title: 'Media', owner_id: 'o1', is_public: true },
    membership: { role: 'member' },
    posts: [{
      id: 'p-media', author_id: 'o1', body: 'Mixed media', image_path: 'channels/ch1/legacy.jpg',
      media_items: [
        { kind: 'video', path: 'channels/ch1/telegram/1.mp4', mime_type: 'video/mp4' },
        { kind: 'sticker', path: 'channels/ch1/telegram/2.webp', mime_type: 'image/webp' }
      ],
      created_at: '2026-01-03T00:00:00Z'
    }]
  });
  const repository = new ChannelFeedRepository(client);
  const result = await repository.getShell('ch1', 'u1');
  assert.equal(result.ok, true);
  assert.equal(result.value.posts[0].image_url, '');
  assert.deepEqual(result.value.posts[0].media_items.map(item => item.media_url), ['', '']);
  const signed = await repository.signPosts(result.value.posts);
  assert.equal(signed.ok, true);
  assert.equal(result.value.posts[0].image_url, 'https://example.com/channels/ch1/legacy.jpg');
  assert.deepEqual(result.value.posts[0].media_items.map(item => item.media_url), [
    'https://example.com/channels/ch1/telegram/1.mp4',
    'https://example.com/channels/ch1/telegram/2.webp'
  ]);
  const postsCall = client.calls.find(call => call.table === 'channel_posts');
  assert.match(postsCall.columns, /media_items/);
});

test('channel assets gallery returns video and sticker media items, not only image_path', async () => {
  const client = createClient({
    posts: [{
      id: 'p-assets', body: 'Assets', image_path: null,
      media_items: [
        { kind: 'video', path: 'channels/ch1/clip.mp4', mime_type: 'video/mp4' },
        { kind: 'sticker', path: 'channels/ch1/sticker.webp', mime_type: 'image/webp' }
      ],
      created_at: '2026-01-04T00:00:00Z'
    }]
  });
  const result = await new ChannelFeedRepository(client).getChannelAssets('ch1');
  assert.equal(result.ok, true);
  assert.deepEqual(result.value.media.map(item => item.kind), ['video', 'sticker']);
  assert.equal(result.value.media[0].media_url, 'https://example.com/channels/ch1/clip.mp4');
});


test('channel shell returns before media signing and signs posts through the deferred method', async () => {
  let releaseSigning;
  const client = createClient({
    channel: { id: 'ch-fast', title: 'Fast channel', owner_id: 'o1', is_public: true },
    membership: { role: 'member' },
    posts: [{ id: 'p-fast', author_id: 'o1', body: 'Текст сразу', image_path: 'channels/ch-fast/a.jpg', created_at: '2026-01-03T00:00:00Z' }]
  });
  client.storage.from = () => ({
    createSignedUrls: paths => new Promise(resolve => { releaseSigning = () => resolve({ data: paths.map(path => ({ path, signedUrl: 'https://cdn.example/' + path })) }); })
  });
  const repository = new ChannelFeedRepository(client);
  const shell = await repository.getShell('ch-fast', 'u1');
  assert.equal(shell.ok, true);
  assert.equal(shell.value.posts[0].body, 'Текст сразу');
  assert.equal(shell.value.posts[0].image_url, '');
  const signing = repository.signPosts(shell.value.posts);
  assert.equal(typeof releaseSigning, 'function');
  releaseSigning();
  const result = await signing;
  assert.equal(result.ok, true);
  assert.equal(shell.value.posts[0].image_url, 'https://cdn.example/channels/ch-fast/a.jpg');
});

test('channel shell remains available when avatar signing rejects', async () => {
  const client = createClient({
    channel: {
      id: 'ch-avatar-failure', title: 'Канал без аватара', owner_id: 'owner',
      avatar_path: 'broken/avatar.png'
    },
    membership: { role: 'member' },
    posts: [{ id: 'p1', author_id: 'owner', body: 'Текст канала', created_at: '2026-12-20T10:00:00Z' }]
  });
  client.storage.from = () => ({
    createSignedUrl: async () => { throw new Error('Storage unavailable'); },
    createSignedUrls: async () => ({ data: [], error: null })
  });
  const result = await new ChannelFeedRepository(client).getShell('ch-avatar-failure', 'u1');
  assert.equal(result.ok, true);
  assert.equal(result.value.avatarUrl, '');
  assert.equal(result.value.posts[0].body, 'Текст канала');
});


test('channel shell keeps core posts visible when optional polls query fails', async () => {
  const client = createClient({
    channel: { id: 'ch-optional-panel', title: 'Основная лента', owner_id: 'owner' },
    membership: { role: 'member' },
    posts: [{ id: 'p-core', author_id: 'owner', body: 'Основной текст', created_at: '2026-12-20T10:00:00Z' }],
    failTable: 'channel_polls'
  });
  const result = await new ChannelFeedRepository(client).getShell('ch-optional-panel', 'member-1');
  assert.equal(result.ok, true);
  assert.equal(result.value.posts[0].body, 'Основной текст');
  assert.deepEqual(result.value.polls, []);
  assert.ok(result.value.degraded.some(item => item.component === 'polls'));
});


test('channel shell keeps core posts visible when an optional query rejects', async () => {
  const client = createClient({
    channel: { id: 'ch-optional-reject', title: 'Основная лента', owner_id: 'owner' },
    membership: { role: 'member' },
    posts: [{ id: 'p-core', author_id: 'owner', body: 'Основной текст', created_at: '2026-12-20T10:00:00Z' }],
    throwTable: 'channel_polls'
  });
  const result = await new ChannelFeedRepository(client).getShell('ch-optional-reject', 'member-1');
  assert.equal(result.ok, true);
  assert.equal(result.value.posts[0].body, 'Основной текст');
  assert.deepEqual(result.value.polls, []);
  assert.ok(result.value.degraded.some(item => item.component === 'polls'));
});


test('channel profile analytics surface query-builder exceptions instead of zero metrics', async () => {
  const client = createClient({ throwTable: 'channel_daily_stats' });
  const result = await new ChannelFeedRepository(client).getProfileDetails('ch-optional-throw');
  assert.equal(result.ok, false);
  assert.match(String(result.error?.message), /channel_daily_stats rejected/);
});

test('channel profile analytics surface rejected query promises instead of zero metrics', async () => {
  const client = createClient();
  const originalFrom = client.from;
  client.from = table => {
    const query = originalFrom(table);
    if (table === 'channel_daily_stats') {
      query.then = (resolve, reject) => Promise.reject(new Error('analytics unavailable')).then(resolve, reject);
    }
    return query;
  };
  const result = await new ChannelFeedRepository(client).getProfileDetails('ch-optional-reject');
  assert.equal(result.ok, false);
  assert.match(String(result.error?.message), /analytics unavailable/);
});


test('channel feed enrichment normalizes ids and skips empty lookups', async () => {
  const client = createClient({
    reactions: [{ post_id: 'p1', user_id: 'u1', emoji: '👍' }],
    votes: [{ poll_id: 'poll1', user_id: 'u1', option_index: 0 }],
    profiles: [{ id: 'o1', username: 'owner' }]
  });
  const result = await new ChannelFeedRepository(client).getEnrichment({
    postIds: ['p1', 'p1', ''],
    pollIds: ['poll1', 'poll1'],
    authorIds: ['o1', 'o1']
  });
  assert.equal(result.ok, true);
  assert.equal(result.value.reactions.length, 1);
  assert.equal(result.value.votes.length, 1);
  assert.equal(result.value.profileById.o1.username, 'owner');
  assert.deepEqual(client.calls.find(call => call.table === 'channel_reactions').inFilters, [['post_id', ['p1']]]);
  assert.deepEqual(client.calls.find(call => call.table === 'channel_poll_votes').inFilters, [['poll_id', ['poll1']]]);
});

test('channel feed enrichment normalizes synchronous query-builder exceptions', async () => {
  const client = createClient({ throwTable: 'channel_reactions' });
  const result = await new ChannelFeedRepository(client).getEnrichment({ postIds: ['p1'] });
  assert.equal(result.ok, false);
  assert.match(String(result.error?.message), /channel_reactions rejected/);
});

test('channel feed enrichment preserves PostgREST errors as Result failures', async () => {
  const client = createClient({ failTable: 'channel_poll_votes' });
  const result = await new ChannelFeedRepository(client).getEnrichment({ pollIds: ['poll1'] });
  assert.equal(result.ok, false);
  assert.match(String(result.error?.message), /channel_poll_votes failed/);
});


test('channel feed enrichment skips all empty identifier queries', async () => {
  const client = createClient();
  const result = await new ChannelFeedRepository(client).getEnrichment();
  assert.equal(result.ok, true);
  assert.deepEqual(result.value.reactions, []);
  assert.deepEqual(result.value.votes, []);
  assert.deepEqual(Object.keys(result.value.profileById), []);
  assert.equal(client.calls.length, 0);
});

test('channel feed enrichment normalizes rejected PostgREST promises', async () => {
  const client = createClient();
  const originalFrom = client.from.bind(client);
  client.from = table => {
    const query = originalFrom(table);
    if (table === 'channel_poll_votes') {
      query.then = (resolve, reject) => Promise.reject(new Error('vote transport unavailable')).then(resolve, reject);
    }
    return query;
  };
  const result = await new ChannelFeedRepository(client).getEnrichment({ pollIds: ['poll1'] });
  assert.equal(result.ok, false);
  assert.match(String(result.error?.message), /vote transport unavailable/);
});


test('channel admin read models enrich join requests, roster and audit actors', async () => {
  const client = createClient({
    joinRequests: [{ id: 'jr1', user_id: 'u1', status: 'pending' }],
    membership: [{ user_id: 'u1', role: 'admin', joined_at: '2026-01-01' }],
    adminActions: [{ id: 'a1', actor_id: 'u1', action: 'pin_post' }],
    profiles: [{ id: 'u1', username: 'admin-user' }]
  });
  const repository = new ChannelFeedRepository(client);
  const requests = await repository.getJoinRequests('ch1');
  const roster = await repository.getAdminRoster('ch1');
  const audit = await repository.getAdminActionLog('ch1');
  assert.equal(requests.ok, true);
  assert.equal(requests.value[0].profile.username, 'admin-user');
  assert.equal(roster.ok, true);
  assert.equal(roster.value[0].profile.username, 'admin-user');
  assert.equal(audit.ok, true);
  assert.equal(audit.value[0].profile.username, 'admin-user');
});

test('channel admin read models normalize query-builder and profile failures', async () => {
  const builderFailure = await new ChannelFeedRepository(createClient({ throwTable: 'channel_join_requests' }))
    .getJoinRequests('ch1');
  assert.equal(builderFailure.ok, false);
  assert.match(String(builderFailure.error?.message), /channel_join_requests rejected/);

  const profileFailure = await new ChannelFeedRepository(createClient({
    membership: [{ user_id: 'u1', role: 'admin' }],
    failTable: 'profiles'
  })).getAdminRoster('ch1');
  assert.equal(profileFailure.ok, false);
  assert.match(String(profileFailure.error?.message), /profiles failed/);
});

test('channel admin read models skip profile queries for empty result sets', async () => {
  const client = createClient({ joinRequests: [] });
  const result = await new ChannelFeedRepository(client).getJoinRequests('ch1');
  assert.equal(result.ok, true);
  assert.deepEqual(result.value, []);
  assert.equal(client.calls.length, 1);
});


test('channel comments read model normalizes synchronous query-builder exceptions', async () => {
  const result = await new ChannelFeedRepository(createClient({ throwTable: 'channel_post_comments' }))
    .getComments('post-1');
  assert.equal(result.ok, false);
  assert.match(String(result.error?.message), /channel_post_comments rejected/);
});

test('channel comments read model normalizes rejected profile queries', async () => {
  const client = createClient({ comments: [{ id: 'c1', author_id: 'u1' }] });
  const originalFrom = client.from.bind(client);
  client.from = table => {
    const query = originalFrom(table);
    if (table === 'profiles') {
      query.then = (resolve, reject) => Promise.reject(new Error('comment profile lookup failed')).then(resolve, reject);
    }
    return query;
  };
  const result = await new ChannelFeedRepository(client).getComments('post-1');
  assert.equal(result.ok, false);
  assert.match(String(result.error?.message), /comment profile lookup failed/);
});

test('channel comments read model skips profile queries for empty comment sets', async () => {
  const client = createClient({ comments: [] });
  const result = await new ChannelFeedRepository(client).getComments('post-1');
  assert.equal(result.ok, true);
  assert.deepEqual(result.value.comments, []);
  assert.deepEqual(Object.keys(result.value.profileById), []);
  assert.equal(client.calls.length, 1);
});


test('channel scheduled posts read model preserves pending order and clamps limits', async () => {
  const client = createClient({
    scheduledPosts: [{ id: 'sp1', status: 'scheduled' }, { id: 'sp2', status: 'scheduled' }]
  });
  const result = await new ChannelFeedRepository(client).getScheduledPosts('ch1', { limit: 500 });
  assert.equal(result.ok, true);
  assert.equal(result.value.length, 2);
  const call = client.calls.find(item => item.table === 'channel_scheduled_posts');
  assert.deepEqual(call.orders, [['scheduled_at', { ascending: true }]]);
  assert.equal(call.limit, 200);
});

test('channel scheduled posts read model normalizes query construction and execution failures', async () => {
  const builderFailure = await new ChannelFeedRepository(createClient({ throwTable: 'channel_scheduled_posts' }))
    .getScheduledPosts('ch1');
  assert.equal(builderFailure.ok, false);
  assert.match(String(builderFailure.error?.message), /channel_scheduled_posts rejected/);

  const queryFailure = await new ChannelFeedRepository(createClient({ failTable: 'channel_scheduled_posts' }))
    .getScheduledPosts('ch1');
  assert.equal(queryFailure.ok, false);
  assert.match(String(queryFailure.error?.message), /channel_scheduled_posts failed/);
});


test('channel post search escapes pattern metacharacters, clamps limits and signs media', async () => {
  const client = createClient({
    posts: [{ id: 'p1', body: 'find me', image_path: 'posts/p1.jpg', media_items: [{ path: 'posts/p1.jpg' }] }]
  });
  const result = await new ChannelFeedRepository(client).searchPosts('ch1', 'a%_b', { limit: 500 });
  assert.equal(result.ok, true);
  assert.equal(result.value[0].image_url, 'https://example.com/posts/p1.jpg');
  assert.equal(result.value[0].media_items[0].media_url, 'https://example.com/posts/p1.jpg');
  const call = client.calls.find(item => item.table === 'channel_posts');
  assert.deepEqual(call.ilike, ['body', '%a\\%\\_b%']);
  assert.equal(call.limit, 50);
  assert.deepEqual(call.orders, [['created_at', { ascending: false }], ['id', { ascending: false }]]);
});

test('older channel posts validate cursors and preserve stable pagination ordering', async () => {
  const client = createClient({ posts: [{ id: 'p1', body: 'older', image_path: 'posts/p1.jpg' }] });
  const result = await new ChannelFeedRepository(client).getOlderPosts('ch1', {
    created_at: '2026-01-01T00:00:00.000Z',
    id: '00000000-0000-4000-8000-000000000001'
  }, { limit: 500 });
  assert.equal(result.ok, true);
  assert.equal(result.value[0].image_url, 'https://example.com/posts/p1.jpg');
  const call = client.calls.find(item => item.table === 'channel_posts');
  assert.match(call.or, /created_at\.lt\./);
  assert.equal(call.limit, 100);
  assert.deepEqual(call.orders, [['created_at', { ascending: false }], ['id', { ascending: false }]]);
});

test('channel post search and older pagination reject invalid input and query failures', async () => {
  const repository = new ChannelFeedRepository(createClient());
  assert.equal((await repository.searchPosts('ch1', 'x')).ok, false);
  assert.equal((await repository.getOlderPosts('ch1', { created_at: 'invalid', id: 'bad' })).ok, false);
  const failed = await new ChannelFeedRepository(createClient({ throwTable: 'channel_posts' })).searchPosts('ch1', 'valid');
  assert.equal(failed.ok, false);
  assert.match(String(failed.error?.message), /channel_posts rejected/);
});
