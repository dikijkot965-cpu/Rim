import { Err, Ok } from '../../core/result.js';

interface QueryResult {
  readonly data: unknown;
  readonly error: unknown;
}

interface Query extends PromiseLike<QueryResult> {
  select(columns: string): this;
  in(column: string, values: readonly string[]): this;
}

export interface ChannelFeedEnrichmentClient {
  from(table: 'channel_reactions' | 'channel_poll_votes' | 'profiles'): Query;
}

export interface ChannelFeedEnrichment {
  readonly reactions: readonly Record<string, unknown>[];
  readonly votes: readonly Record<string, unknown>[];
  readonly profileById: Readonly<Record<string, Record<string, unknown>>>;
}

export interface ChannelFeedEnrichmentIds {
  readonly postIds?: readonly string[];
  readonly pollIds?: readonly string[];
  readonly authorIds?: readonly string[];
}

function uniqueIds(values: readonly string[] | undefined): string[] {
  return [...new Set((values || []).filter(value => typeof value === 'string' && value.length > 0))];
}

function safeQuery(build: () => Query): Promise<QueryResult> {
  // Guard both synchronous query-builder exceptions and asynchronous PostgREST failures.
  return Promise.resolve().then(build).then(
    result => Promise.resolve(result),
    error => ({ data: null, error })
  ).catch(error => ({ data: null, error }));
}

function rows(value: unknown): Record<string, unknown>[] {
  if (!Array.isArray(value)) return [];
  return value.filter((row): row is Record<string, unknown> =>
    row !== null && typeof row === 'object' && !Array.isArray(row)
  );
}

export async function readChannelFeedEnrichment(
  client: ChannelFeedEnrichmentClient,
  ids: ChannelFeedEnrichmentIds = {}
) {
  const postIds = uniqueIds(ids.postIds);
  const pollIds = uniqueIds(ids.pollIds);
  const authorIds = uniqueIds(ids.authorIds);

  const [reactions, votes, profiles] = await Promise.all([
    postIds.length
      ? safeQuery(() => client.from('channel_reactions').select('post_id,user_id,emoji').in('post_id', postIds))
      : Promise.resolve({ data: [], error: null }),
    pollIds.length
      ? safeQuery(() => client.from('channel_poll_votes').select('poll_id,user_id,option_index').in('poll_id', pollIds))
      : Promise.resolve({ data: [], error: null }),
    authorIds.length
      ? safeQuery(() => client.from('profiles').select('id,username,display_name,avatar_url').in('id', authorIds))
      : Promise.resolve({ data: [], error: null })
  ]);

  if (reactions.error) return Err(reactions.error);
  if (votes.error) return Err(votes.error);
  if (profiles.error) return Err(profiles.error);

  const profileById: Record<string, Record<string, unknown>> = Object.create(null);
  for (const profile of rows(profiles.data)) {
    const id = profile.id;
    if (typeof id === 'string' || typeof id === 'number') profileById[String(id)] = profile;
  }

  return Ok({
    reactions: rows(reactions.data),
    votes: rows(votes.data),
    profileById
  } satisfies ChannelFeedEnrichment);
}
