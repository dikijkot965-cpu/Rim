import { Err, Ok, type Result } from '../../core/result.js';

const MEMBER_LIMIT = 300;
const GROUP_LIMIT = 100;
export interface ChannelSettingsQueryResult { readonly data: unknown; readonly error: unknown; }
export interface ChannelSettingsQuery extends PromiseLike<ChannelSettingsQueryResult> { select(columns: string): this; eq(column: string, value: string): this; in(column: string, values: readonly string[]): this; order(column: string, options: { readonly ascending: boolean }): this; limit(value: number): this; maybeSingle(): PromiseLike<ChannelSettingsQueryResult>; }
export interface ChannelSettingsClient { from(table: 'channel_members' | 'conversations' | 'profiles' | 'channel_invite_links'): ChannelSettingsQuery; rpc(name: 'rim_channel_moderation_status', args: { readonly p_channel_id: string }): PromiseLike<ChannelSettingsQueryResult>; }
export interface ChannelSettingsChannel { readonly id?: string | null; readonly owner_id?: unknown; }
export interface ChannelSettingsMember extends Record<string, unknown> { readonly user_id?: unknown; readonly role?: unknown; }
export interface ChannelSettingsProfile extends Record<string, unknown> { readonly id?: unknown; readonly username?: string | null; readonly display_name?: string | null; }
export interface ChannelSettingsAncillary { readonly groups: readonly Record<string, unknown>[]; readonly groupsError: unknown; readonly members: readonly (ChannelSettingsMember & { readonly profile: ChannelSettingsProfile | Record<string, never> })[]; readonly moderation: readonly Record<string, unknown>[]; readonly moderationError: unknown; readonly invites: readonly Record<string, unknown>[]; readonly invitesError: unknown; }
export type ChannelSettingsResult<T> = Result<T, unknown>;
function clamp(value: unknown, min: number, max: number, fallback: number): number { const parsed = Number(value); return Number.isFinite(parsed) ? Math.min(max, Math.max(min, Math.trunc(parsed))) : fallback; }
function rows(value: unknown): readonly Record<string, unknown>[] { return Array.isArray(value) ? value as readonly Record<string, unknown>[] : []; }

/** Read-only settings projection. Mutations remain owned by existing RPC-backed commands. */
export class ChannelSettingsRepository {
  private readonly client: ChannelSettingsClient;
  private readonly memberLimit: number;
  private readonly groupLimit: number;
  constructor(client: ChannelSettingsClient, { memberLimit = MEMBER_LIMIT, groupLimit = GROUP_LIMIT }: { readonly memberLimit?: number; readonly groupLimit?: number } = {}) { this.client = client; this.memberLimit = clamp(memberLimit, 1, 500, MEMBER_LIMIT); this.groupLimit = clamp(groupLimit, 1, 200, GROUP_LIMIT); }
  async canManage(channel: ChannelSettingsChannel | null | undefined, userId: string | null | undefined): Promise<ChannelSettingsResult<boolean>> {
    if (!channel?.id || !userId) return Ok(false);
    if (String(channel.owner_id) === String(userId)) return Ok(true);
    const { data, error } = await this.client.from('channel_members').select('role').eq('channel_id', channel.id).eq('user_id', userId).maybeSingle();
    if (error) return Err(error);
    const membership = data && typeof data === 'object' ? data as Record<string, unknown> : null;
    return Ok(membership?.role === 'admin');
  }
  async getAncillary(channelId: string | null | undefined, { includeInvites = false }: { readonly includeInvites?: boolean } = {}): Promise<ChannelSettingsResult<ChannelSettingsAncillary>> {
    if (!channelId) return Err(new Error('Channel settings require a channel id.'));
    const inviteQuery = includeInvites ? this.client.from('channel_invite_links').select('id,invite_code,max_uses,uses_count,expires_at,revoked,created_at').eq('channel_id', channelId).order('created_at', { ascending: false }).limit(50) : Promise.resolve({ data: [], error: null });
    const [groupsResult, membersResult, moderationResult, invitesResult] = await Promise.all([
      this.client.from('conversations').select('id,title').eq('type', 'group').order('created_at', { ascending: false }).limit(this.groupLimit),
      this.client.from('channel_members').select('user_id,role').eq('channel_id', channelId).limit(this.memberLimit),
      this.client.rpc('rim_channel_moderation_status', { p_channel_id: channelId }), inviteQuery
    ]);
    if (membersResult.error) return Err(membersResult.error);
    const members = rows(membersResult.data) as readonly ChannelSettingsMember[];
    const memberIds = [...new Set(members.map(row => row.user_id).filter(Boolean).map(String))];
    let profiles: readonly ChannelSettingsProfile[] = [];
    if (memberIds.length) { const result = await this.client.from('profiles').select('id,username,display_name').in('id', memberIds); if (result.error) return Err(result.error); profiles = rows(result.data) as readonly ChannelSettingsProfile[]; }
    const profileById = Object.fromEntries(profiles.map(profile => [String(profile.id), profile])) as Record<string, ChannelSettingsProfile>;
    const memberRows = members.map(member => ({ user_id: member.user_id, role: member.role, profile: profileById[String(member.user_id)] || {} }));
    return Ok({ groups: rows(groupsResult.data), groupsError: groupsResult.error || null, members: memberRows, moderation: rows(moderationResult.data), moderationError: moderationResult.error || null, invites: rows(invitesResult.data), invitesError: invitesResult.error || null });
  }
}
