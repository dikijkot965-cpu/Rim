import { Err, Ok } from '../../core/result.js';
import { readChannelProfileDetails } from './channel-profile-details.js';
import { readChannelFeedEnrichment } from './channel-feed-enrichment.js';
import { readChannelAdminActionLog, readChannelAdminRoster, readChannelJoinRequests } from './channel-admin-read-model.js';
import { readChannelComments } from './channel-comments-read-model.js';
import { readChannelScheduledPosts } from './channel-scheduled-posts.js';
import { readOlderChannelPosts, searchChannelPosts } from './channel-posts-search-read-model.js';
export { escapeChannelSearchPattern } from './channel-posts-search-read-model.js';

export interface ChannelFeedMediaItem extends Record<string, unknown> {
  readonly path?: string | null;
  readonly media_url?: string;
}
export interface ChannelFeedPost extends Record<string, unknown> {
  readonly id: string;
  readonly image_path?: string | null;
  image_url?: string;
  readonly body?: string | null;
  media_items?: ChannelFeedMediaItem[];
  readonly created_at?: string;
}
export interface ChannelFeedOptions {
  readonly postLimit?: number;
  readonly pollLimit?: number;
  readonly commentLimit?: number;
}
interface DatabaseResult {
  readonly data: any;
  readonly error: any;
  readonly count?: number | null;
}
interface QueryBuilder extends PromiseLike<DatabaseResult> {
  select(columns?: string, options?: { count?: 'exact'; head?: boolean }): this;
  eq(column: string, value: unknown): this;
  in(column: string, values: readonly unknown[]): this;
  order(column: string, options: { ascending: boolean }): this;
  limit(value: number): this;
  ilike(column: string, pattern: string): this;
  or(expression: string): this;
  maybeSingle(): PromiseLike<DatabaseResult>;
  single(): PromiseLike<DatabaseResult>;
  insert(values: Record<string, unknown>): this;
  update(values: Record<string, unknown>): this;
  delete(): this;
}
export interface ChannelFeedClient {
  from(table: string): QueryBuilder;
  rpc(name: string, args: Record<string, unknown>): PromiseLike<DatabaseResult>;
  storage: {
    from(bucket: string): {
      createSignedUrl(path: string, expiresIn: number): PromiseLike<DatabaseResult>;
      createSignedUrls(paths: string[], expiresIn: number): PromiseLike<DatabaseResult>;
    };
  };
}
interface ChannelRecord extends Record<string, unknown> {
  readonly id: string;
  readonly avatar_path?: string | null;
}
interface SignedUrlRecord {
  readonly path?: string;
  readonly signedUrl?: string;
}
interface ChannelCursor {
  readonly created_at: string;
  readonly id: string;
}
interface ChannelAdminOptions { readonly limit?: number; }

const DEFAULT_POST_LIMIT = 30;
const DEFAULT_POLL_LIMIT = 20;
const DEFAULT_COMMENT_LIMIT = 100;
const SIGNED_MEDIA_URL_TTL_SECONDS = 1800;
// Secondary channel panels must degrade on both PostgREST errors and rejected
// network/query promises. Keep the required membership + post timeline strict.
const safeOptionalQuery = (build: () => PromiseLike<DatabaseResult>): Promise<DatabaseResult> => Promise.resolve().then(build)
  .catch((error: any) => ({ data: null, error }));

async function signPostMedia(client: ChannelFeedClient, posts: ChannelFeedPost[]): Promise<Map<string, string>> {
  const paths = [...new Set((posts || []).flatMap(post => [
    post?.image_path,
    ...(Array.isArray(post?.media_items) ? post.media_items.map(item => item?.path) : [])
  ]).filter((path): path is string => typeof path === 'string' && path.length > 0))];
  const signedByPath = new Map<string, string>();
  const batches: string[][] = [];
  for (let offset = 0; offset < paths.length; offset += 100) batches.push(paths.slice(offset, offset + 100));
  // Sign independent batches concurrently, with a small cap to avoid a burst
  // on large channels while keeping the first page responsive.
  for (let offset = 0; offset < batches.length; offset += 4) {
    await Promise.all(batches.slice(offset, offset + 4).map(async batch => {
      try {
        const result = await client.storage.from('chat-files').createSignedUrls(batch, SIGNED_MEDIA_URL_TTL_SECONDS);
        for (const item of (result?.data || []) as SignedUrlRecord[]) {
          if (item?.path && item?.signedUrl) signedByPath.set(item.path, item.signedUrl);
        }
      } catch { /* a media signing failure must not hide the post text */ }
    }));
  }
  for (const post of posts || []) {
    post.image_url = post.image_path ? (signedByPath.get(post.image_path) || '') : '';
    if (Array.isArray(post.media_items)) {
      post.media_items = post.media_items.map(item => ({
        ...item,
        media_url: item?.path ? (signedByPath.get(item.path) || '') : ''
      }));
    } else {
      post.media_items = [];
    }
  }
  return signedByPath;
}

/**
 * Channel feed read model plus explicit server-authorized pin mutation.
 * Other legacy mutations remain on their existing RPC / command paths.
 */
export class ChannelFeedRepository {
  readonly client: ChannelFeedClient;
  readonly postLimit: number;
  readonly pollLimit: number;
  readonly commentLimit: number;
  constructor(client: ChannelFeedClient, {
    postLimit = DEFAULT_POST_LIMIT,
    pollLimit = DEFAULT_POLL_LIMIT,
    commentLimit = DEFAULT_COMMENT_LIMIT
  }: ChannelFeedOptions = {}) {
    this.client = client;
    this.postLimit = clamp(postLimit, 1, 100, DEFAULT_POST_LIMIT);
    this.pollLimit = clamp(pollLimit, 1, 50, DEFAULT_POLL_LIMIT);
    this.commentLimit = clamp(commentLimit, 1, 200, DEFAULT_COMMENT_LIMIT);
  }

  async getShell(channelId: string | null | undefined, userId: string | null | undefined) {
    if (!channelId) return Err(new Error('Channel feed requires a channel id.'));
    if (!userId) return Err(new Error('Channel feed requires an authenticated user.'));

    const channelResult = await this.client
      .from('channels')
      .select('id,title,description,username,is_public,owner_id,avatar_path,created_at,discussion_conversation_id,e2e_mode,e2e_epoch,e2e_protocol')
      .eq('id', channelId)
      .maybeSingle();

    if (channelResult.error) return Err(channelResult.error);
    if (!channelResult.data) return Err(new Error('Канал не найден.'));

    const channel = channelResult.data as ChannelRecord;

    const [membershipResult, postsResult, pollsResult, pinnedResult, avatarResult, membersCountResult, managersCountResult] = await Promise.all([
      this.client
        .from('channel_members')
        .select('role')
        .eq('channel_id', channelId)
        .eq('user_id', userId)
        .maybeSingle(),
      this.client
        .from('channel_posts')
        .select('id,channel_id,author_id,body,image_path,media_items,created_at,edited_at,is_pinned,pinned_at,pinned_by')
        .eq('channel_id', channelId)
        .order('created_at', { ascending: false })
        .order('id', { ascending: false })
        .limit(this.postLimit),
      safeOptionalQuery(() => this.client
        .from('channel_polls')
        .select('id,channel_id,question,options,is_closed,created_at')
        .eq('channel_id', channelId)
        .order('created_at', { ascending: false })
        .limit(this.pollLimit)),
      safeOptionalQuery(() => this.client
        .from('channel_posts')
        .select('id,channel_id,author_id,body,image_path,media_items,created_at,edited_at,is_pinned,pinned_at,pinned_by')
        .eq('channel_id', channelId)
        .eq('is_pinned', true)
        .order('pinned_at', { ascending: false })
        .order('id', { ascending: false })
        .limit(5)),
      channel.avatar_path
        ? Promise.resolve()
          .then(() => this.client.storage.from('avatars').createSignedUrl(channel.avatar_path as string, 1800))
          .catch(() => ({ data: null, error: null }))
        : Promise.resolve({ data: null, error: null }),
      safeOptionalQuery(() => this.client.from('channel_members').select('user_id', { count: 'exact', head: true }).eq('channel_id', channelId)),
      safeOptionalQuery(() => this.client.from('channel_members').select('user_id', { count: 'exact', head: true }).eq('channel_id', channelId).in('role', ['admin', 'moderator']))
    ]);

    // Membership and the publication timeline are required to establish
    // access and render the channel. Secondary panels (polls, pinned posts,
    // aggregate counters) must not make an otherwise readable channel fail.
    if (membershipResult.error) return Err(membershipResult.error);
    if (postsResult.error) return Err(postsResult.error);
    const degraded: Array<{ component: string; message: string }> = [];
    if (pollsResult.error) degraded.push({ component: 'polls', message: pollsResult.error.message || String(pollsResult.error) });
    if (pinnedResult.error) degraded.push({ component: 'pinned-posts', message: pinnedResult.error.message || String(pinnedResult.error) });
    if (membersCountResult.error) degraded.push({ component: 'member-count', message: membersCountResult.error.message || String(membersCountResult.error) });
    if (managersCountResult.error) degraded.push({ component: 'manager-count', message: managersCountResult.error.message || String(managersCountResult.error) });
    // Avatar and media signing failures are non-fatal for publication text.
    const avatarUrl = avatarResult?.data?.signedUrl || '';

    const membership = (membershipResult.data || null) as { role?: string } | null;
    const posts = (Array.isArray(postsResult.data) ? postsResult.data : []) as ChannelFeedPost[];
    const polls = !pollsResult.error && Array.isArray(pollsResult.data) ? pollsResult.data as Record<string, unknown>[] : [];
    const pinnedPosts = !pinnedResult.error && Array.isArray(pinnedResult.data) ? pinnedResult.data as ChannelFeedPost[] : [];
    // Keep a stable media shape for the first text-only paint. Signed URLs are
    // filled by signPosts after the feed shell is already visible.
    for (const post of [...posts, ...pinnedPosts]) {
      post.image_url = '';
      post.media_items = Array.isArray(post.media_items)
        ? post.media_items.map(item => ({ ...item, media_url: '' }))
        : [];
    }
    // Media URL signing is deliberately deferred until after the first feed
    // paint. Text and post metadata must not wait on Storage URL generation.
    return Ok({
      channel,
      membership,
      posts,
      hasMorePosts: posts.length === this.postLimit,
      polls,
      pinnedPosts,
      degraded,
      memberCount: !membersCountResult.error ? (membersCountResult.count || 0) : 0,
      managerCount: !managersCountResult.error ? (managersCountResult.count || 0) : 0,
      avatarUrl,
      joined: !!membership,
      role: membership?.role || ''
    });
  }

  async signPosts(posts: ChannelFeedPost[]) {
    const rows = Array.isArray(posts) ? posts : [];
    try {
      await signPostMedia(this.client, rows);
      return Ok(rows);
    } catch (error) {
      return Err(error);
    }
  }

  async getProfileDetails(channelId: string) {
    return readChannelProfileDetails(this.client, channelId);
  }


  async getJoinRequests(channelId: string, options: ChannelAdminOptions = {}) {
    return readChannelJoinRequests(this.client, channelId, options);
  }

  async reviewJoinRequest(requestId: string, decision: 'approved' | 'rejected' | string) {
    if (!requestId || !['approved', 'rejected'].includes(decision)) return Err(new Error('Invalid join request decision.'));
    const result = await this.client.rpc('rim_channel_review_join_request', {
      p_request_id: requestId, p_decision: decision
    });
    return result.error ? Err(result.error) : Ok(result.data === true);
  }

  async getScheduledPosts(channelId: string, { limit = 100 }: { limit?: number } = {}) {
    return readChannelScheduledPosts(this.client, channelId, limit);
  }

  async schedulePost(channelId: string, authorId: string, body: string, scheduledAt: string | number | Date) {
    const text = String(body || '').trim();
    const date = new Date(scheduledAt);
    if (!channelId || !authorId || !text) return Err(new Error('Добавьте текст публикации.'));
    if (!Number.isFinite(date.getTime()) || date.getTime() < Date.now() + 60_000) return Err(new Error('Выберите время минимум через минуту.'));
    const result = await this.client.from('channel_scheduled_posts').insert({
      channel_id: channelId, author_id: authorId, body: text, media_paths: [], scheduled_at: date.toISOString(), status: 'scheduled'
    }).select().single();
    return result.error ? Err(result.error) : Ok(result.data);
  }

  async cancelScheduledPost(id: string) {
    if (!id) return Err(new Error('Scheduled post id is required.'));
    const result = await this.client.from('channel_scheduled_posts').delete().eq('id', id).eq('status', 'scheduled').select('id').maybeSingle();
    if (result.error) return Err(result.error);
    return result.data ? Ok(true) : Err(new Error('Публикация уже обработана или недоступна.'));
  }

  async publishScheduledPost(id: string) {
    if (!id) return Err(new Error('Scheduled post id is required.'));
    const result = await this.client.rpc('rim_channel_publish_scheduled', { p_scheduled_id: id });
    if (result.error) return Err(result.error);
    return result.data ? Ok({ id: result.data }) : Err(new Error('Отложенная публикация не найдена или уже обработана.'));
  }

  async getAdminRoster(channelId: string, options: ChannelAdminOptions = {}) {
    return readChannelAdminRoster(this.client, channelId, options);
  }

  async getAdminActionLog(channelId: string, options: ChannelAdminOptions = {}) {
    return readChannelAdminActionLog(this.client, channelId, options);
  }

  async logAdminAction(channelId: string, actorId: string, action: string, targetType = '', targetId = '', details: Record<string, unknown> = {}) {
    const safeDetails = details && typeof details === 'object' && !Array.isArray(details) ? details : {};
    if (!channelId || !actorId || !/^[a-z][a-z0-9_.-]{0,79}$/.test(String(action || ''))) {
      return Err(new Error('Invalid channel audit event.'));
    }
    const result = await this.client.from('channel_admin_action_log').insert({
      channel_id: channelId, actor_id: actorId, action: String(action),
      target_type: String(targetType || '').slice(0, 40), target_id: String(targetId || '').slice(0, 160),
      details: safeDetails
    }).select('id').single();
    return result.error ? Err(result.error) : Ok(result.data);
  }

  async searchPosts(channelId: string, query: string, { limit = 50 }: { limit?: number } = {}) {
    return searchChannelPosts(this.client, channelId, query, limit, posts => signPostMedia(this.client, posts as ChannelFeedPost[]));
  }

  async getChannelAssets(channelId: string, { limit = 60 }: { limit?: number } = {}) {
    if (!channelId) return Err(new Error('Channel assets require a channel id.'));
    const result = await this.client.from('channel_posts')
      .select('id,body,image_path,media_items,created_at')
      .eq('channel_id', channelId)
      .order('created_at', { ascending: false })
      .limit(clamp(limit, 1, 100, 60));
    if (result.error) return Err(result.error);
    const rows = (Array.isArray(result.data) ? result.data : []) as ChannelFeedPost[];
    const urls = await signPostMedia(this.client, rows);
    const links = [];
    for (const row of rows) {
      const matches = String(row.body || '').match(/https?:\/\/[^\s<>"']+/g) || [];
      for (const url of matches) links.push({ url, postId: row.id, created_at: row.created_at });
    }
    return Ok({
      media: rows.flatMap(row => {
        const items = Array.isArray(row.media_items) && row.media_items.length
          ? row.media_items
          : row.image_path ? [{ kind: 'photo', path: row.image_path, media_url: urls.get(row.image_path) || '' }] : [];
        return items.map(item => ({ ...item, post_id: row.id, created_at: row.created_at, media_url: item.media_url || (item.path ? urls.get(item.path) : '') || '' }));
      }),
      links: links.slice(0, 100)
    });
  }

  async updatePost(postId: string, body: string) {
    const text=String(body||'').trim();
    if(!postId||!text||text.length>8000)return Err(new Error('Публикация должна содержать от 1 до 8000 символов.'));
    const result=await this.client.from('channel_posts').update({body:text,edited_at:new Date().toISOString()}).eq('id',postId).select('id,body,edited_at').maybeSingle();
    if(result.error)return Err(result.error);return result.data?Ok(result.data):Err(new Error('Публикация недоступна для редактирования.'));
  }

  async deletePost(postId: string) {
    if(!postId)return Err(new Error('Post id is required.'));
    const result=await this.client.from('channel_posts').delete().eq('id',postId).select('id').maybeSingle();
    if(result.error)return Err(result.error);return result.data?Ok(true):Err(new Error('Публикация недоступна для удаления.'));
  }

  async pinPost(postId: string, pinned = true) {
    if (!postId) return Err(new Error('postId is required'));
    const response = await this.client.rpc('rim_channel_pin_post', {
      p_post_id: postId,
      p_pinned: pinned === true
    });
    return response.error ? Err(response.error) : Ok(response.data === true);
  }

  async getOlderPosts(channelId: string, cursor: ChannelCursor | null, { limit = this.postLimit }: { limit?: number } = {}) {
    return readOlderChannelPosts(this.client, channelId, cursor, limit, this.postLimit, posts => signPostMedia(this.client, posts as ChannelFeedPost[]));
  }

  async getEnrichment(ids: { postIds?: string[]; pollIds?: string[]; authorIds?: string[] } = {}) {
    return readChannelFeedEnrichment(this.client, ids);
  }

  async getComments(postId: string) {
    return readChannelComments(this.client, postId, this.commentLimit);
  }
}

function clamp(value: unknown, min: number, max: number, fallback: number): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, Math.trunc(parsed)));
}

function unique(values: readonly unknown[]): string[] {
  return [...new Set(values.filter(id => id != null && id !== '').map(String))];
}
