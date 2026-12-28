import { Err, Ok, type Result } from '../../core/result.js';

export interface GroupSettingsRow {
  readonly id: string;
  readonly title: string | null;
  readonly description: string | null;
  readonly is_private: boolean;
  readonly created_by: string;
  readonly avatar_path: string | null;
  readonly type: string;
  readonly e2e_mode: string | null;
  readonly e2e_epoch: number | null;
  readonly e2e_protocol: string | null;
  readonly [key: string]: unknown;
}
export interface GroupMemberRow {
  readonly user_id: string;
  readonly role: string | null;
  readonly joined_at: string | null;
}
export interface GroupProfileRow {
  readonly id: string;
  readonly username: string | null;
  readonly display_name: string | null;
}
export interface GroupSettingsProjection {
  readonly group: GroupSettingsRow & { readonly invite_code: string | null };
  readonly members: GroupMemberRow[];
  readonly profileById: Record<string, GroupProfileRow>;
  readonly ownMembership: GroupMemberRow | null;
  readonly isCreator: boolean;
  readonly isManager: boolean;
}

interface DatabaseResponse<T> {
  readonly data: T | null;
  readonly error: unknown | null;
}
interface GroupQuery<T> extends PromiseLike<DatabaseResponse<T>> {
  select(columns: string): GroupQuery<T>;
  eq(column: string, value: string): GroupQuery<T>;
  in(column: string, values: readonly string[]): GroupQuery<T>;
  order(column: string, options: { ascending: boolean }): GroupQuery<T>;
  single(): Promise<DatabaseResponse<T>>;
  maybeSingle(): Promise<DatabaseResponse<T>>;
}
export interface GroupRepositoryClient {
  from(table: 'conversations' | 'conversation_members' | 'profiles'): GroupQuery<unknown>;
  rpc(name: 'rim_group_get_invite_code', args: { p_conversation_id: string }): Promise<DatabaseResponse<string>>;
}

/**
 * Read-only group settings projection.
 * Membership mutations, role changes, invites and ownership transfer remain
 * owned by the existing RPC-backed commands. Server RPCs must recheck authority.
 */
export class GroupRepository {
  readonly client: GroupRepositoryClient;

  constructor(client: GroupRepositoryClient) {
    this.client = client;
  }

  /**
   * Loads the manager-only settings projection.
   *
   * Non-managers receive only the group shell and their own membership row.
   * Member rosters, profile details, and invite codes are fetched only after
   * the caller has been classified as a manager. This is data minimization,
   * not an authorization boundary: RLS and mutation RPCs remain authoritative.
   */
  async getSettingsProjection(
    conversationId: string | null | undefined,
    userId: string | null | undefined
  ): Promise<Result<GroupSettingsProjection>> {
    if (!conversationId) return Err(new Error('Group settings require a conversation id.'));
    if (!userId) return Err(new Error('Group settings require an authenticated user.'));

    const groupQuery = this.client.from('conversations')
      .select('id,title,description,is_private,created_by,avatar_path,type,e2e_mode,e2e_epoch,e2e_protocol')
      .eq('id', conversationId) as GroupQuery<GroupSettingsRow>;
    const membershipQuery = this.client.from('conversation_members')
      .select('user_id,role,joined_at')
      .eq('conversation_id', conversationId)
      .eq('user_id', userId) as GroupQuery<GroupMemberRow>;
    const [groupResult, ownMembershipResult] = await Promise.all([
      groupQuery.single(),
      membershipQuery.maybeSingle()
    ]);

    if (groupResult.error) return Err(groupResult.error);
    if (ownMembershipResult.error) return Err(ownMembershipResult.error);

    const group = groupResult.data;
    if (!group || group.type !== 'group') {
      return Err(new Error('Группа не найдена.'));
    }

    const ownMembership = ownMembershipResult.data || null;
    const isCreator = String(group.created_by) === String(userId);
    const isManager = isCreator || ['owner', 'admin'].includes(ownMembership?.role || '');

    if (!isManager) {
      return Ok({
        group: { ...group, invite_code: null },
        members: [],
        profileById: {},
        ownMembership,
        isCreator,
        isManager: false
      });
    }

    // Ask the server to authorize the caller before loading the full member
    // roster. The supplied userId above is only a UI hint and can be forged;
    // this RPC derives identity from auth.uid() and is the real boundary.
    const inviteResult = await this.client.rpc('rim_group_get_invite_code', {
      p_conversation_id: conversationId
    });
    if (inviteResult.error) return Err(inviteResult.error);

    const membersQuery = this.client.from('conversation_members')
      .select('user_id,role,joined_at')
      .eq('conversation_id', conversationId)
      .order('joined_at', { ascending: true }) as GroupQuery<GroupMemberRow[]>;
    const membersResult = await membersQuery;
    if (membersResult.error) return Err(membersResult.error);

    const members = Array.isArray(membersResult.data) ? membersResult.data : [];
    const memberIds = [...new Set(
      members
        .map(row => row?.user_id)
        .filter(id => id != null && id !== '')
        .map(String)
    )];

    let profiles: GroupProfileRow[] = [];
    if (memberIds.length) {
      const profilesQuery = this.client.from('profiles')
        .select('id,username,display_name')
        .in('id', memberIds) as GroupQuery<GroupProfileRow[]>;
      const profilesResult = await profilesQuery;
      if (profilesResult.error) return Err(profilesResult.error);
      profiles = Array.isArray(profilesResult.data) ? profilesResult.data : [];
    }

    const profileById: Record<string, GroupProfileRow> = Object.fromEntries(
      profiles.map(profile => [String(profile.id), profile])
    );

    return Ok({
      group: { ...group, invite_code: inviteResult.data ?? null },
      members,
      profileById,
      ownMembership,
      isCreator,
      isManager: true
    });
  }
}
