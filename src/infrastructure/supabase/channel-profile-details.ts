import { Err, Ok } from '../../core/result.js';

interface QueryResult {
  readonly data: unknown;
  readonly error: unknown;
  readonly count?: number | null;
}

interface Query extends PromiseLike<QueryResult> {
  select(columns: string, options?: { count?: 'exact'; head?: boolean }): this;
  eq(column: string, value: string | boolean): this;
  order(column: string, options: { ascending: boolean }): this;
  limit(value: number): this;
}

export interface ChannelProfileReadClient {
  from(table: 'channel_daily_stats' | 'channel_scheduled_posts' | 'channel_join_requests' | 'channel_invite_links' | 'channel_member_moderation'): Query;
}

export interface ChannelProfileDetails {
  readonly dailyStats: readonly Record<string, unknown>[];
  readonly scheduledCount: number | null;
  readonly pendingCount: number | null;
  readonly inviteCount: number | null;
  readonly restrictedCount: number | null;
}

function safeQuery(build: () => Query): Promise<QueryResult> {
  // Query construction itself can throw (for example when a schema cache or
  // client adapter is unavailable), and thenables can reject asynchronously.
  return Promise.resolve().then(build).then(
    result => Promise.resolve(result),
    error => ({ data: null, error, count: null })
  ).catch(error => ({ data: null, error, count: null }));
}

function countOrNull(result: QueryResult): number | null {
  if (result.error) return null;
  if (result.count == null) return 0;
  const count = Number(result.count);
  return Number.isFinite(count) && count >= 0 ? count : null;
}

/** Optional analytics must never prevent an otherwise usable channel profile. */
export async function readChannelProfileDetails(
  client: ChannelProfileReadClient,
  channelId: string | null | undefined
) {
  if (!channelId) return Err(new Error('Channel profile requires a channel id.'));

  const [daily, scheduled, pending, invites, restricted] = await Promise.all([
    safeQuery(() => client.from('channel_daily_stats')
      .select('stat_date,views_count,subscribers_count,posts_count,reactions_count')
      .eq('channel_id', channelId)
      .order('stat_date', { ascending: false })
      .limit(30)),
    safeQuery(() => client.from('channel_scheduled_posts')
      .select('id', { count: 'exact', head: true })
      .eq('channel_id', channelId).eq('status', 'scheduled')),
    safeQuery(() => client.from('channel_join_requests')
      .select('id', { count: 'exact', head: true })
      .eq('channel_id', channelId).eq('status', 'pending')),
    safeQuery(() => client.from('channel_invite_links')
      .select('id', { count: 'exact', head: true })
      .eq('channel_id', channelId).eq('revoked', false)),
    safeQuery(() => client.from('channel_member_moderation')
      .select('user_id', { count: 'exact', head: true })
      .eq('channel_id', channelId).eq('action', 'ban'))
  ]);

  // Do not turn a missing table or RLS failure into convincing zero analytics.
  if (daily.error) return Err(daily.error);
  const dailyStats = Array.isArray(daily.data)
    ? daily.data.filter((row): row is Record<string, unknown> => !!row && typeof row === 'object')
    : [];

  return Ok({
    dailyStats,
    scheduledCount: countOrNull(scheduled),
    pendingCount: countOrNull(pending),
    inviteCount: countOrNull(invites),
    restrictedCount: countOrNull(restricted)
  } satisfies ChannelProfileDetails);
}
