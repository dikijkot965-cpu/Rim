import { Err, Ok, type Result } from '../../core/result.js';

const MEMBER_LIMIT = 300;
const GROUP_LIMIT = 100;

interface QueryResult {
  readonly data: unknown;
  readonly error: unknown;
}
interface Query extends PromiseLike<QueryResult> {
  select(columns: string): this;
  eq(column: string, value: string): this;
  in(column: string, values: string[]): this;
  order(column: string, options: { ascending: boolean }): this;
  limit(value: number): this;
  maybeSingle(): PromiseLike<QueryResult>;
}
export interface ChannelSettingsClient {
  from(table: 'channel_members' | 'conversations' | 'profiles' | 'channel_invite_links'): Query;
  rpc(name: 'rim_channel_moderation_status', args: { p_channel_id: string }): PromiseLike<QueryResult>;
}
interface ChannelMemberRow {
  readonly user_id?: unknown;
  readonly role?: unknown;
}
interface ProfileRow {
  readonly id?: unknown;
  readonly username?: string | null;
  readonly display_name?: string | null;
}
export interface ChannelSettingsAncillary {
  readonly groups: readonly Record<string, unknown>[];
  readonly groupsError: unknown;
  readonly members: readonly { readonly user_id?: unknown; readonly role?: unknown; readonly profile: ProfileRow | Record<string, never> }[];
  readonly moderation: readonly Record<string, unknown>[];
  readonly moderationError: unknown;
  readonly invites: readonly Record<string, unknown>[];
  readonly invitesError: unknown;
}
export type ChannelSettingsResult<T> = Result<T, unknown>;

/**
 * Read-only channel settings projection.
 * Save, moderation, avatar and role mutations remain on legacy commands / RPCs.
 */
export class ChannelSettingsRepository {
  private readonly client: ChannelSettingsClient;
  private readonly memberLimit: number;
  private readonly groupLimit: number;
  constructor(client: ChannelSettingsClient, { memberLimit = MEMBER_LIMIT, groupLimit = GROUP_LIMIT }: { memberLimit?: number; groupLimit?: number } = {}) {
    this.client = client;
    this.memberLimit = clamp(memberLimit, 1, 500, MEMBER_LIMIT);
    this.groupLimit = clamp(groupLimit, 1, 200, GROUP_LIMIT);
  }

  async canManage(channel: { id?: string | null; owner_id?: unknown } | null | undefined, userId: string | null | undefined): Promise<ChannelSettingsResult<boolean>> {
    if (!channel?.id || !userId) return Ok(false);
    if (String(channel.owner_id) === String(userId)) return Ok(true);

    const { data, error } = await this.client
      .from('channel_members')
      .select('role')
      .eq('channel_id', channel.id)
      .eq('user_id', userId)
      .maybeSingle();

    if (error) return Err(error);
    const membership = data && typeof data === 'object' ? data as Record<string, unknown> : null;
    return Ok(membership?.role === 'admin');
  }

  async getAncillary(channelId: string | null | undefined, { includeInvites = false }: { includeInvites?: boolean } = {}): Promise<ChannelSettingsResult<ChannelSettingsAncillary>> {
    if (!channelId) return Err(new Error('Channel settings require a channel id.'));

    const inviteQuery = includeInvites
      ? this.client.from('channel_invite_links')
          .select('id,invite_code,max_uses,uses_count,expires_at,revoked,created_at')
          .eq('channel_id', channelId)
          .order('created_at', { ascending: false })
          .limit(50)
      : Promise.resolve({ data: [], error: null });

    const [groupsResult, membersResult, moderationResult, invitesResult] = await Promise.all([
      this.client
        .from('conversations')
        .select('id,title')
        .eq('type', 'group')
        .order('created_at', { ascending: false })
        .limit(this.groupLimit),
      this.client
        .from('channel_members')
        .select('user_id,role')
        .eq('channel_id', channelId)
        .limit(this.memberLimit),
      this.client.rpc('rim_channel_moderation_status', { p_channel_id: channelId }),
      inviteQuery
    ]);

    if (membersResult.error) return Err(membersResult.error);

    const members: ChannelMemberRow[] = Array.isArray(membersResult.data) ? membersResult.data as ChannelMemberRow[] : [];
    const memberIds = [...new Set(members.map(row => row.user_id).filter(Boolean).map(String))];

    let profiles: ProfileRow[] = [];
    if (memberIds.length) {
      const profilesResult = await this.client
        .from('profiles')
        .select('id,username,display_name')
        .in('id', memberIds);
      if (profilesResult.error) return Err(profilesResult.error);
      profiles = Array.isArray(profilesResult.data) ? profilesResult.data as ProfileRow[] : [];
    }

    const profileById = Object.fromEntries(profiles.map(profile => [String(profile.id), profile])) as Record<string, ProfileRow>;
    const memberRows = members.map(member => ({
      user_id: member.user_id,
      role: member.role,
      profile: profileById[String(member.user_id)] || {}
    }));

    return Ok({
      groups: groupsResult.error ? [] : (Array.isArray(groupsResult.data) ? groupsResult.data as Record<string, unknown>[] : []),
      groupsError: groupsResult.error || null,
      members: memberRows,
      moderation: moderationResult.error ? [] : (Array.isArray(moderationResult.data) ? moderationResult.data as Record<string, unknown>[] : []),
      moderationError: moderationResult.error || null,
      invites: invitesResult.error ? [] : (Array.isArray(invitesResult.data) ? invitesResult.data as Record<string, unknown>[] : []),
      invitesError: invitesResult.error || null
    });
  }
}

function clamp(value: unknown, min: number, max: number, fallback: number): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, Math.trunc(parsed)));
}
