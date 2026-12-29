import { Err, Ok, type Result } from '../../core/result.js';

const DEFAULT_CHANNEL_LIMIT = 300;
export interface ChannelDirectoryRecord extends Record<string, unknown> { readonly id?: string; readonly avatar_path?: string | null; }
export interface ChannelMembershipRecord extends Record<string, unknown> { readonly channel_id?: unknown; }
export interface ChannelQueryResult<T> { readonly data: T | null; readonly error: unknown; }
export interface ChannelQuery<T> extends PromiseLike<ChannelQueryResult<T>> { select(columns: string): this; order(column: string, options: { readonly ascending: boolean }): this; limit(value: number): this; eq(column: string, value: string): this; }
export interface ChannelAvatarRecord { readonly path?: string | null; readonly signedUrl?: string | null; }
export interface ChannelRepositoryClient {
  from(table: 'channels'): ChannelQuery<readonly ChannelDirectoryRecord[]>;
  from(table: 'channel_members'): ChannelQuery<readonly ChannelMembershipRecord[]>;
  readonly storage?: { from(bucket: 'avatars'): { createSignedUrls(paths: readonly string[], expiresIn: number): PromiseLike<ChannelQueryResult<readonly ChannelAvatarRecord[]>> } };
}
export interface ChannelDirectorySnapshot { readonly channels: readonly ChannelDirectoryRecord[]; readonly subscribedChannelIds: readonly string[]; }
export type ChannelDirectoryResult = Result<ChannelDirectorySnapshot, unknown>;

/** Read-only channel directory adapter. Membership mutations remain RPC-owned. */
export class ChannelRepository {
  private readonly client: ChannelRepositoryClient;
  readonly limit: number;
  constructor(client: ChannelRepositoryClient, { limit = DEFAULT_CHANNEL_LIMIT }: { readonly limit?: number } = {}) {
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
    const avatarMap = new Map<string, string>();
    if (avatarPaths.length && this.client.storage) {
      try {
        const { data: signed, error } = await this.client.storage.from('avatars').createSignedUrls(avatarPaths, 1800);
        if (!error && Array.isArray(signed)) for (const item of signed) if (item.path && item.signedUrl) avatarMap.set(item.path, item.signedUrl);
      } catch { /* Optional avatar signing must not make the directory unavailable. */ }
    }
    return Ok({
      channels: channelRows.map(channel => { const avatarUrl = channel.avatar_path ? avatarMap.get(channel.avatar_path) : undefined; return avatarUrl ? { ...channel, avatar_url: avatarUrl } : channel; }),
      subscribedChannelIds: [...new Set((memberships.data || []).map(row => row?.channel_id).filter(id => id != null && id !== '').map(String))]
    });
  }
}
