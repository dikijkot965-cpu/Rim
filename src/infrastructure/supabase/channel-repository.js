import { Err, Ok } from '../../core/result.js';

const DEFAULT_CHANNEL_LIMIT = 300;

/** Read-only channel directory adapter. Membership mutations remain RPC-owned. */
export class ChannelRepository {
  constructor(client, { limit = DEFAULT_CHANNEL_LIMIT } = {}) {
    this.client = client;
    const parsed = Number(limit);
    this.limit = Number.isFinite(parsed) ? Math.min(500, Math.max(1, Math.trunc(parsed))) : DEFAULT_CHANNEL_LIMIT;
  }
  async getDirectory(userId) {
    if (!userId) return Err(new Error('Channel directory requires an authenticated user.'));
    const [channels, memberships] = await Promise.all([
      this.client.from('channels').select('id,title,description,is_public,username,avatar_path,catalog_category,created_at').order('created_at', { ascending: false }).limit(this.limit),
      this.client.from('channel_members').select('channel_id').eq('user_id', userId)
    ]);
    if (channels.error) return Err(channels.error);
    if (memberships.error) return Err(memberships.error);
    const channelRows = Array.isArray(channels.data) ? channels.data : [];
    const avatarPaths = channelRows.filter(channel => channel.avatar_path).map(channel => channel.avatar_path);
    const avatarMap = new Map();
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
