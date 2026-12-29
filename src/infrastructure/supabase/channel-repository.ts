import { Err, Ok, type Result } from '../../core/result.js';

const DEFAULT_CHANNEL_LIMIT = 300;

interface ChannelRow extends Record<string, unknown> {
  readonly avatar_path?: string | null;
}
interface MembershipRow {
  readonly channel_id?: unknown;
}
interface QueryResult<T> {
  readonly data: T | null;
  readonly error: unknown;
}
interface Query<T> extends PromiseLike<QueryResult<T>> {
  select(columns: string): this;
  order(column: string, options: { ascending: boolean }): this;
  limit(value: number): this;
  eq(column: string, value: string): this;
}
export interface ChannelRepositoryClient {
  from(table: 'channels'): Query<ChannelRow[]>;
  from(table: 'channel_members'): Query<MembershipRow[]>;
  storage: {
    from(bucket: 'avatars'): {
      createSignedUrls(paths: string[], expiresIn: number): PromiseLike<QueryResult<Array<{ path?: string; signedUrl?: string }>>>;
    };
  };
}
export interface ChannelDirectorySnapshot {
  readonly channels: readonly ChannelRow[];
  readonly subscribedChannelIds: readonly string[];
}
export type ChannelDirectoryResult = Result<ChannelDirectorySnapshot, unknown>;

/** Read-only channel directory adapter. Membership mutations remain owned by the
 * existing RPC-backed legacy commands until their authorization contract is migrated. */
export class ChannelRepository {
  private readonly client: ChannelRepositoryClient;
  readonly limit: number;
  constructor(client: ChannelRepositoryClient, { limit = DEFAULT_CHANNEL_LIMIT }: { limit?: number } = {}) {
    this.client = client;
    const parsed = Number(limit);
    this.limit = Number.isFinite(parsed) ? Math.min(500, Math.max(1, Math.trunc(parsed))) : DEFAULT_CHANNEL_LIMIT;
  }

  async getDirectory(userId: string | null | undefined): Promise<ChannelDirectoryResult> {
    if (!userId) return Err(new Error('Channel directory requires an authenticated user.'));

    const [channels, memberships] = await Promise.all([
      this.client.from('channels').select('id,title,description,is_public,username,avatar_path,catalog_category,created_at').order('created_at', { ascending: false }).limit(this.limit),
      this.client.from('channel_members').select('channel_id').eq('user_id', userId)
    ]);

    if (channels.error) return Err(channels.error);
    if (memberships.error) return Err(memberships.error);

    const channelRows = Array.isArray(channels.data) ? channels.data : [];
    const avatarPaths = channelRows.filter(channel => channel.avatar_path).map(channel => channel.avatar_path as string);
    let avatarMap = new Map<string, string>();
    if (avatarPaths.length) {
      const { data: signed, error: avatarError } = await this.client.storage.from('avatars').createSignedUrls(avatarPaths, 1800);
      if (avatarError) { /* Avatar rendering is optional; the directory remains usable. */ }
      avatarMap = new Map((signed || []).filter((item): item is { path: string; signedUrl: string } => Boolean(item.path && item.signedUrl)).map(item => [item.path, item.signedUrl] as [string, string]));
    }
    return Ok({
      channels: channelRows.map(channel => { const avatarUrl = avatarMap.get(channel.avatar_path as string); return avatarUrl ? { ...channel, avatar_url: avatarUrl } : channel; }),
      subscribedChannelIds: [...new Set((memberships.data || [])
        .map(row => row?.channel_id)
        .filter(id => id != null && id !== '')
        .map(String))]
    });
  }
}
