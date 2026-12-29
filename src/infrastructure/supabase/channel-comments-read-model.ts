import { Err, Ok } from '../../core/result.js';

interface QueryResult {
  readonly data: unknown;
  readonly error: unknown;
}

interface Query extends PromiseLike<QueryResult> {
  select(columns: string): this;
  eq(column: string, value: string): this;
  in(column: string, values: readonly string[]): this;
  order(column: string, options: { ascending: boolean }): this;
  limit(value: number): this;
}

export interface ChannelCommentsReadClient {
  from(table: 'channel_post_comments' | 'profiles'): Query;
}

export interface ChannelCommentsReadModel {
  readonly comments: readonly Record<string, unknown>[];
  readonly profileById: Readonly<Record<string, Record<string, unknown>>>;
}

function uniqueIds(values: readonly unknown[]): string[] {
  return [...new Set(values.filter(value => value != null && value !== '').map(String))];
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

export async function readChannelComments(
  client: ChannelCommentsReadClient,
  postId: string | null | undefined,
  limit: number
) {
  if (!postId) return Err(new Error('Comments require a post id.'));
  const commentsResult = await safeQuery(() => client.from('channel_post_comments')
    .select('id,post_id,author_id,body,reply_to_comment_id,created_at')
    .eq('post_id', postId)
    .order('created_at', { ascending: true })
    .limit(limit));
  if (commentsResult.error) return Err(commentsResult.error);

  const comments = rows(commentsResult.data);
  const authorIds = uniqueIds(comments.map(row => row.author_id));
  let profileById: Record<string, Record<string, unknown>> = Object.create(null);
  if (authorIds.length) {
    const profilesResult = await safeQuery(() => client.from('profiles')
      .select('id,username,display_name,avatar_url')
      .in('id', authorIds));
    if (profilesResult.error) return Err(profilesResult.error);
    profileById = Object.create(null);
    for (const profile of rows(profilesResult.data)) {
      const id = profile.id;
      if (typeof id === 'string' || typeof id === 'number') profileById[String(id)] = profile;
    }
  }

  return Ok({ comments, profileById } satisfies ChannelCommentsReadModel);
}
