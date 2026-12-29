import { Err, Ok } from '../../core/result.js';

interface QueryResult {
  readonly data: unknown;
  readonly error: unknown;
}

interface Query extends PromiseLike<QueryResult> {
  select(columns: string): this;
  eq(column: string, value: string): this;
  ilike(column: string, pattern: string): this;
  or(expression: string): this;
  order(column: string, options: { ascending: boolean }): this;
  limit(value: number): this;
}

export interface ChannelPostSearchClient {
  from(table: 'channel_posts'): Query;
}

export interface ChannelPostCursor {
  readonly created_at?: string;
  readonly id?: string;
}

export type SignChannelPostMedia = (posts: Record<string, unknown>[]) => Promise<unknown>;

function clampLimit(value: number | undefined, max: number, fallback: number): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(1, Math.trunc(parsed)));
}

function rows(value: unknown): Record<string, unknown>[] {
  if (!Array.isArray(value)) return [];
  return value.filter((row): row is Record<string, unknown> =>
    row !== null && typeof row === 'object' && !Array.isArray(row)
  );
}

function safeQuery(build: () => Query): Promise<QueryResult> {
  return Promise.resolve().then(build).then(
    result => Promise.resolve(result),
    error => ({ data: null, error })
  ).catch(error => ({ data: null, error }));
}

async function signMedia(
  sign: SignChannelPostMedia,
  posts: Record<string, unknown>[]
): Promise<unknown> {
  try {
    return await sign(posts);
  } catch (error) {
    return error;
  }
}

export function escapeChannelSearchPattern(value: unknown): string {
  return String(value ?? '').trim().replace(/[\\%_]/g, '\\$&');
}

export async function searchChannelPosts(
  client: ChannelPostSearchClient,
  channelId: string | null | undefined,
  query: unknown,
  limit: number | undefined,
  sign: SignChannelPostMedia
) {
  const term = String(query ?? '').trim();
  if (!channelId) return Err(new Error('Channel search requires a channel id.'));
  if (term.length < 2 || term.length > 80) return Err(new Error('Поисковый запрос должен содержать от 2 до 80 символов.'));

  const pattern = '%' + escapeChannelSearchPattern(term) + '%';
  const result = await safeQuery(() => client.from('channel_posts')
    .select('id,channel_id,author_id,body,image_path,media_items,created_at,edited_at,is_pinned,pinned_at,pinned_by')
    .eq('channel_id', channelId)
    .ilike('body', pattern)
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })
    .limit(clampLimit(limit, 50, 50)));
  if (result.error) return Err(result.error);

  const posts = rows(result.data);
  if (posts.length) {
    const mediaError = await signMedia(sign, posts);
    if (mediaError instanceof Error) return Err(mediaError);
  }
  return Ok(posts);
}

export async function readOlderChannelPosts(
  client: ChannelPostSearchClient,
  channelId: string | null | undefined,
  cursor: ChannelPostCursor | null | undefined,
  limit: number | undefined,
  defaultLimit: number,
  sign: SignChannelPostMedia
) {
  if (!channelId || !cursor?.created_at || !cursor?.id) {
    return Err(new Error('A valid channel and post cursor are required.'));
  }
  const stamp = new Date(cursor.created_at);
  const safeId = String(cursor.id);
  if (!Number.isFinite(stamp.getTime()) || !/^[0-9a-f-]{36}$/i.test(safeId)) {
    return Err(new Error('Invalid channel post cursor.'));
  }

  const iso = stamp.toISOString();
  const result = await safeQuery(() => client.from('channel_posts')
    .select('id,channel_id,author_id,body,image_path,created_at,edited_at,is_pinned,pinned_at,pinned_by')
    .eq('channel_id', channelId)
    .or(`created_at.lt.${iso},and(created_at.eq.${iso},id.lt.${safeId})`)
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })
    .limit(clampLimit(limit, 100, defaultLimit)));
  if (result.error) return Err(result.error);

  const posts = rows(result.data);
  if (posts.length) {
    const mediaError = await signMedia(sign, posts);
    if (mediaError instanceof Error) return Err(mediaError);
  }
  return Ok(posts);
}
