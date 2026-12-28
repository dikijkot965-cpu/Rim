import { Err, Ok } from "../../core/result.js";
class GroupRepository {
  constructor(client) {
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
  async getSettingsProjection(conversationId, userId) {
    if (!conversationId) return Err(new Error("Group settings require a conversation id."));
    if (!userId) return Err(new Error("Group settings require an authenticated user."));
    const [groupResult, ownMembershipResult] = await Promise.all([
      this.client.from("conversations").select("id,title,description,is_private,created_by,avatar_path,type,e2e_mode,e2e_epoch,e2e_protocol").eq("id", conversationId).single(),
      this.client.from("conversation_members").select("user_id,role,joined_at").eq("conversation_id", conversationId).eq("user_id", userId).maybeSingle()
    ]);
    if (groupResult.error) return Err(groupResult.error);
    if (ownMembershipResult.error) return Err(ownMembershipResult.error);
    const group = groupResult.data;
    if (!group || group.type !== "group") {
      return Err(new Error("\u0413\u0440\u0443\u043F\u043F\u0430 \u043D\u0435 \u043D\u0430\u0439\u0434\u0435\u043D\u0430."));
    }
    const ownMembership = ownMembershipResult.data || null;
    const isCreator = String(group.created_by) === String(userId);
    const isManager = isCreator || ["owner", "admin"].includes(ownMembership?.role || "");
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
    const inviteResult = await this.client.rpc("rim_group_get_invite_code", {
      p_conversation_id: conversationId
    });
    if (inviteResult.error) return Err(inviteResult.error);
    const membersResult = await this.client.from("conversation_members").select("user_id,role,joined_at").eq("conversation_id", conversationId).order("joined_at", { ascending: true });
    if (membersResult.error) return Err(membersResult.error);
    const members = Array.isArray(membersResult.data) ? membersResult.data : [];
    const memberIds = [...new Set(
      members.map((row) => row?.user_id).filter((id) => id != null && id !== "").map(String)
    )];
    let profiles = [];
    if (memberIds.length) {
      const profilesResult = await this.client.from("profiles").select("id,username,display_name").in("id", memberIds);
      if (profilesResult.error) return Err(profilesResult.error);
      profiles = Array.isArray(profilesResult.data) ? profilesResult.data : [];
    }
    const profileById = Object.fromEntries(
      profiles.map((profile) => [String(profile.id), profile])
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
export {
  GroupRepository
};
