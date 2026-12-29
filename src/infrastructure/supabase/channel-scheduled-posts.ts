import { Err, Ok } from '../../core/result.js';

interface QueryResult {
  readonly data: unknown;
  readonly error: unknown;
}

interface Query extends PromiseLike<QueryResult> {
  select(columns: string): this;
  eq(column: string, value: string): this;
  order(column: string, options: { ascending: boolean }): this;
  limit(value: number): this;
}

export interface ChannelScheduledPostsClient {
  from(table: 'channel_scheduled_posts'): Query;
}

function clampLimit(value: number | undefined): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return 100;
  return Math.min(200, Math.max(1, Math.trunc(parsed)));
}

function safeQuery(build: () => Query): Promise<QueryResult> {
  return Promise.resolve().then(build).then(
    result => Promise.resolve(result),
    error => ({ data: null, error })
  ).catch(error => ({ data: null, error }));
}

export async function readChannelScheduledPosts(
  client: ChannelScheduledPostsClient,
  channelId: string | null | undefined,
  limit = 100
) {
  if (!channelId) return Err(new Error('Channel id is required.'));
  const result = await safeQuery(() => client.from('channel_scheduled_posts')
    .select('id,channel_id,author_id,body,media_paths,scheduled_at,status,created_at')
    .eq('channel_id', channelId)
    .eq('status', 'scheduled')
    .order('scheduled_at', { ascending: true })
    .limit(clampLimit(limit)));
  if (result.error) return Err(result.error);
  return Ok(Array.isArray(result.data) ? result.data : []);
}
