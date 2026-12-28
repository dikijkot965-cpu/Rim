import { normalizeMemberRole } from "../domain/membership.js";
import { Err, Ok } from "../core/result.js";
function isRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
class GroupCommandService {
  client;
  getUser;
  getConversations;
  notify;
  closeModal;
  afterCreate;
  reopenSettings;
  openConversation;
  reloadConversations;
  confirm;
  prompt;
  logger;
  inFlight = /* @__PURE__ */ new Set();
  constructor({
    client,
    getUser,
    getConversations = () => [],
    notify = () => {
    },
    closeModal = () => {
    },
    afterCreate = async () => {
    },
    reopenSettings = async () => {
    },
    openConversation = async () => {
    },
    reloadConversations = async () => {
    },
    confirm = globalThis.confirm?.bind(globalThis),
    prompt = globalThis.prompt?.bind(globalThis),
    logger = null
  } = {}) {
    this.client = client;
    this.getUser = getUser;
    this.getConversations = getConversations;
    this.notify = notify;
    this.closeModal = closeModal;
    this.afterCreate = afterCreate;
    this.reopenSettings = reopenSettings;
    this.openConversation = openConversation;
    this.reloadConversations = reloadConversations;
    this.confirm = confirm || (() => false);
    this.prompt = prompt || (() => null);
    this.logger = logger;
  }
  #requireClient() {
    if (!this.client) throw new Error("Supabase client is unavailable.");
    return this.client;
  }
  async exclusive(key, operation) {
    if (this.inFlight.has(key)) return Err(new Error("\u041E\u043F\u0435\u0440\u0430\u0446\u0438\u044F \u0443\u0436\u0435 \u0432\u044B\u043F\u043E\u043B\u043D\u044F\u0435\u0442\u0441\u044F."));
    this.inFlight.add(key);
    try {
      return await operation();
    } catch (error) {
      return Err(error);
    } finally {
      this.inFlight.delete(key);
    }
  }
  #requireUser() {
    const user = this.getUser?.();
    if (!user?.id) return Err(new Error("\u0422\u0440\u0435\u0431\u0443\u0435\u0442\u0441\u044F \u0432\u0445\u043E\u0434 \u0432 \u0420\u0418\u041C."));
    return Ok(user);
  }
  async #runUiEffect(event, operation, details = {}) {
    try {
      await operation();
      return true;
    } catch (error) {
      try {
        this.logger?.warn?.(`group.${event}.failed`, {
          ...details,
          message: error instanceof Error ? error.message : String(error)
        });
      } catch {
      }
      return false;
    }
  }
  async create({
    title,
    memberUsernames = [],
    isPublic = false,
    isSecret = false,
    avatarFile = null
  } = {}) {
    const user = this.#requireUser();
    if (!user.ok) return user;
    const groupTitle = String(title ?? "").trim();
    if (isSecret && isPublic) return Err(new Error("\u0421\u0435\u043A\u0440\u0435\u0442\u043D\u0430\u044F \u0433\u0440\u0443\u043F\u043F\u0430 \u0434\u043E\u043B\u0436\u043D\u0430 \u0431\u044B\u0442\u044C \u043F\u0440\u0438\u0432\u0430\u0442\u043D\u043E\u0439."));
    if (!groupTitle || groupTitle.length > 60) {
      return Err(new Error("\u041D\u0430\u0437\u0432\u0430\u043D\u0438\u0435 \u0433\u0440\u0443\u043F\u043F\u044B \u0434\u043E\u043B\u0436\u043D\u043E \u0441\u043E\u0434\u0435\u0440\u0436\u0430\u0442\u044C \u043E\u0442 1 \u0434\u043E 60 \u0441\u0438\u043C\u0432\u043E\u043B\u043E\u0432."));
    }
    const names = [...new Set((Array.isArray(memberUsernames) ? memberUsernames : []).map((name) => String(name || "").trim().replace(/^@/, "").toLowerCase()).filter(Boolean))];
    return this.exclusive("group-create", async () => {
      let ids = [];
      if (names.length) {
        const { data, error } = await this.#requireClient().from("profiles").select("id,username").in("username", names);
        if (error) return Err(error);
        const rows = Array.isArray(data) ? data.filter(isRecord) : [];
        const found = new Set(rows.map((row) => String(row.username || "").toLowerCase()));
        if (names.some((name) => !found.has(name))) {
          return Err(new Error("\u041F\u0440\u043E\u0432\u0435\u0440\u044C usernames \u0443\u0447\u0430\u0441\u0442\u043D\u0438\u043A\u043E\u0432: \u043D\u0435\u043A\u043E\u0442\u043E\u0440\u044B\u0435 \u043D\u0435 \u043D\u0430\u0439\u0434\u0435\u043D\u044B."));
        }
        ids = [...new Set(rows.map((row) => row.id).filter((id) => typeof id === "string" && id.length > 0))];
      }
      let avatarPath = null;
      if (avatarFile) {
        if (avatarFile.size > 3 * 1024 * 1024) {
          return Err(new Error("\u0410\u0432\u0430\u0442\u0430\u0440 \u0433\u0440\u0443\u043F\u043F\u044B \u043D\u0435 \u0434\u043E\u043B\u0436\u0435\u043D \u043F\u0440\u0435\u0432\u044B\u0448\u0430\u0442\u044C 3 \u041C\u0411."));
        }
        if (!["image/jpeg", "image/png", "image/webp", "image/gif"].includes(avatarFile.type)) {
          return Err(new Error("\u0424\u043E\u0440\u043C\u0430\u0442 \u0430\u0432\u0430\u0442\u0430\u0440\u0430 \u043D\u0435 \u043F\u043E\u0434\u0434\u0435\u0440\u0436\u0438\u0432\u0430\u0435\u0442\u0441\u044F."));
        }
        const ext = (avatarFile.name?.split(".").pop() || "jpg").toLowerCase().replace(/[^a-z0-9]/g, "") || "jpg";
        avatarPath = `${user.value.id}/groups/${crypto.randomUUID()}.${ext}`;
        const { error: uploadError } = await this.#requireClient().storage.from("avatars").upload(avatarPath, avatarFile, {
          contentType: avatarFile.type,
          upsert: false
        });
        if (uploadError) return Err(uploadError);
      }
      const cleanupAvatar = async () => {
        if (!avatarPath) return;
        await this.#runUiEffect("create.avatar_cleanup", async () => {
          const { error: cleanupError } = await this.#requireClient().storage.from("avatars").remove([avatarPath]);
          if (cleanupError) throw cleanupError;
        }, { path: avatarPath });
      };
      let created;
      try {
        created = await this.#requireClient().rpc("rim_create_group_chat_v2", {
          p_title: groupTitle,
          p_invited_users: ids,
          p_is_private: !isPublic,
          p_avatar_path: avatarPath,
          p_e2e_enabled: isSecret === true
        });
      } catch (error) {
        await cleanupAvatar();
        return Err(error);
      }
      if (created.error) {
        await cleanupAvatar();
        return Err(created.error);
      }
      const createdRecord = isRecord(created.data) ? created.data : null;
      const conversationId = typeof created.data === "string" ? created.data : typeof createdRecord?.id === "string" ? createdRecord.id : typeof createdRecord?.conversation_id === "string" ? createdRecord.conversation_id : null;
      if (!conversationId) {
        await cleanupAvatar();
        return Err(new Error("\u0421\u0435\u0440\u0432\u0435\u0440 \u0441\u043E\u0437\u0434\u0430\u043B \u0433\u0440\u0443\u043F\u043F\u0443, \u043D\u043E \u043D\u0435 \u0432\u0435\u0440\u043D\u0443\u043B \u0435\u0451 \u0438\u0434\u0435\u043D\u0442\u0438\u0444\u0438\u043A\u0430\u0442\u043E\u0440."));
      }
      await this.#runUiEffect("create.modal_close", () => this.closeModal?.(), { conversationId });
      await this.#runUiEffect("create.refresh", () => this.afterCreate(conversationId), { conversationId });
      return Ok({ id: conversationId, is_private: !isPublic, is_secret: isSecret === true, e2e_mode: isSecret ? "required" : "off", avatar_path: avatarPath });
    });
  }
  async joinPublic(conversationId) {
    const user = this.#requireUser();
    if (!user.ok) return user;
    if (!conversationId) return Err(new Error("\u041D\u0435 \u0443\u043A\u0430\u0437\u0430\u043D\u0430 \u0433\u0440\u0443\u043F\u043F\u0430."));
    return this.exclusive(`group-join-public:${conversationId}`, async () => {
      const { data, error } = await this.#requireClient().rpc("rim_group_join_public", {
        p_conversation_id: conversationId
      });
      if (error) return Err(error);
      const joinedId = typeof data === "string" && data ? data : conversationId;
      await this.#runUiEffect("join.reload", () => this.reloadConversations(), { conversationId: joinedId });
      await this.#runUiEffect("join.open", () => this.openConversation(joinedId), { conversationId: joinedId });
      return Ok(joinedId);
    });
  }
  async saveSettings(conversationId, { title, description = "", isPrivate = true } = {}) {
    const user = this.#requireUser();
    if (!user.ok) return user;
    if (!conversationId) return Err(new Error("\u041D\u0435 \u0443\u043A\u0430\u0437\u0430\u043D\u0430 \u0433\u0440\u0443\u043F\u043F\u0430."));
    const groupTitle = String(title ?? "").trim();
    const groupDescription = String(description ?? "");
    if (!groupTitle || groupTitle.length > 100) {
      return Err(new Error("\u041D\u0430\u0437\u0432\u0430\u043D\u0438\u0435 \u0433\u0440\u0443\u043F\u043F\u044B \u0434\u043E\u043B\u0436\u043D\u043E \u0441\u043E\u0434\u0435\u0440\u0436\u0430\u0442\u044C \u043E\u0442 1 \u0434\u043E 100 \u0441\u0438\u043C\u0432\u043E\u043B\u043E\u0432."));
    }
    if (groupDescription.length > 1e3) {
      return Err(new Error("\u041E\u043F\u0438\u0441\u0430\u043D\u0438\u0435 \u0433\u0440\u0443\u043F\u043F\u044B \u043D\u0435 \u0434\u043E\u043B\u0436\u043D\u043E \u043F\u0440\u0435\u0432\u044B\u0448\u0430\u0442\u044C 1000 \u0441\u0438\u043C\u0432\u043E\u043B\u043E\u0432."));
    }
    return this.exclusive(`group-save:${conversationId}`, async () => {
      const { data, error } = await this.#requireClient().rpc("rim_group_update_settings", {
        p_conversation_id: conversationId,
        p_title: groupTitle,
        p_description: groupDescription,
        p_is_private: isPrivate !== false,
        p_avatar_path: null
      });
      if (error) return Err(error);
      await this.#runUiEffect("settings.state", () => {
        const chat = (this.getConversations?.() || []).find((row) => String(row.id) === String(conversationId));
        if (chat && isRecord(data)) Object.assign(chat, data);
      }, { conversationId });
      await this.#runUiEffect("settings.modal_close", () => this.closeModal?.(), { conversationId });
      await this.#runUiEffect("settings.refresh", () => this.openConversation(conversationId), { conversationId });
      return Ok(data || true);
    });
  }
  async addMember(conversationId, username) {
    const user = this.#requireUser();
    if (!user.ok) return user;
    const name = String(username ?? "").trim();
    if (!conversationId || !name) return Err(new Error("\u0412\u0432\u0435\u0434\u0438\u0442\u0435 @username."));
    return this.exclusive(`group-add:${conversationId}:${name}`, async () => {
      const { error } = await this.#requireClient().rpc("rim_group_add_member", {
        p_conversation_id: conversationId,
        p_username: name
      });
      if (error) return Err(error);
      await this.#runUiEffect("member.add.refresh", () => this.reopenSettings(conversationId), { conversationId });
      return Ok(true);
    });
  }
  async removeMember(conversationId, userId, { skipConfirm = false } = {}) {
    const user = this.#requireUser();
    if (!user.ok) return user;
    if (!conversationId || !userId) return Err(new Error("\u041D\u0435 \u0443\u043A\u0430\u0437\u0430\u043D \u0443\u0447\u0430\u0441\u0442\u043D\u0438\u043A."));
    if (!skipConfirm && !this.confirm("\u0423\u0434\u0430\u043B\u0438\u0442\u044C \u0443\u0447\u0430\u0441\u0442\u043D\u0438\u043A\u0430 \u0438\u0437 \u0433\u0440\u0443\u043F\u043F\u044B?")) return Ok({ cancelled: true });
    return this.exclusive(`group-remove:${conversationId}:${userId}`, async () => {
      const { error } = await this.#requireClient().rpc("rim_group_remove_member", {
        p_conversation_id: conversationId,
        p_user_id: userId
      });
      if (error) return Err(error);
      await this.#runUiEffect("member.remove.refresh", () => this.reopenSettings(conversationId), { conversationId });
      return Ok(true);
    });
  }
  async setRole(conversationId, userId, role) {
    const user = this.#requireUser();
    if (!user.ok) return user;
    if (!conversationId || !userId || !role) return Err(new Error("\u041D\u0435 \u0443\u043A\u0430\u0437\u0430\u043D\u044B \u0433\u0440\u0443\u043F\u043F\u0430, \u0443\u0447\u0430\u0441\u0442\u043D\u0438\u043A \u0438\u043B\u0438 \u0440\u043E\u043B\u044C."));
    const normalizedRole = normalizeMemberRole(role);
    return this.exclusive(`group-role:${conversationId}:${userId}`, async () => {
      const { error } = await this.#requireClient().rpc("rim_group_set_member_role", {
        p_conversation_id: conversationId,
        p_user_id: userId,
        p_role: normalizedRole
      });
      if (error) return Err(error);
      await this.#runUiEffect("member.role.refresh", () => this.reopenSettings(conversationId), { conversationId });
      return Ok(true);
    });
  }
  async leave(conversationId, { skipConfirm = false } = {}) {
    const user = this.#requireUser();
    if (!user.ok) return user;
    if (!conversationId) return Err(new Error("\u041D\u0435 \u0443\u043A\u0430\u0437\u0430\u043D\u0430 \u0433\u0440\u0443\u043F\u043F\u0430."));
    if (!skipConfirm && !this.confirm("\u041F\u043E\u043A\u0438\u043D\u0443\u0442\u044C \u0433\u0440\u0443\u043F\u043F\u0443?")) return Ok({ cancelled: true });
    return this.exclusive(`group-leave:${conversationId}`, async () => {
      const { error } = await this.#requireClient().rpc("rim_group_leave", { p_conversation_id: conversationId });
      if (error) return Err(error);
      await this.#runUiEffect("leave.reload", () => this.reloadConversations(), { conversationId });
      return Ok(true);
    });
  }
  async uploadAvatar(conversationId, file) {
    const user = this.#requireUser();
    if (!user.ok) return user;
    if (!conversationId || !file) return Err(new Error("\u041D\u0435\u0442 \u0444\u0430\u0439\u043B\u0430 \u0438\u043B\u0438 \u0433\u0440\u0443\u043F\u043F\u044B."));
    if (file.size > 3 * 1024 * 1024) return Err(new Error("\u0410\u0432\u0430\u0442\u0430\u0440 \u0433\u0440\u0443\u043F\u043F\u044B \u043D\u0435 \u0434\u043E\u043B\u0436\u0435\u043D \u043F\u0440\u0435\u0432\u044B\u0448\u0430\u0442\u044C 3 \u041C\u0411."));
    if (!["image/jpeg", "image/png", "image/webp", "image/gif"].includes(file.type)) {
      return Err(new Error("\u0424\u043E\u0440\u043C\u0430\u0442 \u0430\u0432\u0430\u0442\u0430\u0440\u0430 \u043D\u0435 \u043F\u043E\u0434\u0434\u0435\u0440\u0436\u0438\u0432\u0430\u0435\u0442\u0441\u044F."));
    }
    return this.exclusive(`group-avatar:${conversationId}`, async () => {
      const ext = (file.name?.split(".").pop() || "jpg").toLowerCase().replace(/[^a-z0-9]/g, "") || "jpg";
      const path = `${user.value.id}/groups/${conversationId}/${crypto.randomUUID()}.${ext}`;
      const { error: up } = await this.#requireClient().storage.from("avatars").upload(path, file, {
        contentType: file.type || "image/jpeg",
        upsert: false
      });
      if (up) return Err(up);
      const cleanupUploadedAvatar = async () => this.#runUiEffect("avatar.cleanup", async () => {
        const { error: cleanupError } = await this.#requireClient().storage.from("avatars").remove([path]);
        if (cleanupError) throw cleanupError;
      }, { conversationId, path });
      let current;
      try {
        current = await this.#requireClient().from("conversations").select("title,description,is_private").eq("id", conversationId).single();
      } catch (error) {
        await cleanupUploadedAvatar();
        return Err(error);
      }
      if (current.error) {
        await cleanupUploadedAvatar();
        return Err(current.error);
      }
      let updated;
      try {
        updated = await this.#requireClient().rpc("rim_group_update_settings", {
          p_conversation_id: conversationId,
          p_title: isRecord(current.data) && typeof current.data.title === "string" ? current.data.title : "\u0413\u0440\u0443\u043F\u043F\u0430",
          p_description: isRecord(current.data) && typeof current.data.description === "string" ? current.data.description : "",
          p_is_private: isRecord(current.data) ? current.data.is_private : true,
          p_avatar_path: path
        });
      } catch (error) {
        await cleanupUploadedAvatar();
        return Err(error);
      }
      if (updated.error) {
        await cleanupUploadedAvatar();
        return Err(updated.error);
      }
      const data = updated.data;
      await this.#runUiEffect("avatar.state", () => {
        const chat = (this.getConversations?.() || []).find((row) => String(row.id) === String(conversationId));
        if (chat) chat.avatar_path = path;
      }, { conversationId });
      await this.#runUiEffect("avatar.refresh", () => this.reopenSettings(conversationId), { conversationId });
      return Ok(data || true);
    });
  }
  async createInvite(conversationId) {
    const user = this.#requireUser();
    if (!user.ok) return user;
    if (!conversationId) return Err(new Error("\u041D\u0435 \u0443\u043A\u0430\u0437\u0430\u043D\u0430 \u0433\u0440\u0443\u043F\u043F\u0430."));
    return this.exclusive(`group-invite:${conversationId}`, async () => {
      const { data, error } = await this.#requireClient().rpc("rim_group_create_invite", {
        p_conversation_id: conversationId
      });
      if (error) return Err(error);
      await this.#runUiEffect("invite.create.refresh", () => this.reopenSettings(conversationId), { conversationId });
      return Ok(data);
    });
  }
  async revokeInvite(conversationId, { skipConfirm = false } = {}) {
    const user = this.#requireUser();
    if (!user.ok) return user;
    if (!conversationId) return Err(new Error("\u041D\u0435 \u0443\u043A\u0430\u0437\u0430\u043D\u0430 \u0433\u0440\u0443\u043F\u043F\u0430."));
    if (!skipConfirm && !this.confirm("\u041E\u0442\u043E\u0437\u0432\u0430\u0442\u044C \u0441\u0441\u044B\u043B\u043A\u0443 \u043F\u0440\u0438\u0433\u043B\u0430\u0448\u0435\u043D\u0438\u044F?")) return Ok({ cancelled: true });
    return this.exclusive(`group-invite-revoke:${conversationId}`, async () => {
      const { error } = await this.#requireClient().rpc("rim_group_revoke_invite", {
        p_conversation_id: conversationId
      });
      if (error) return Err(error);
      await this.#runUiEffect("invite.revoke.refresh", () => this.reopenSettings(conversationId), { conversationId });
      return Ok(true);
    });
  }
  async transferOwner(conversationId, username, { skipConfirm = false } = {}) {
    const user = this.#requireUser();
    if (!user.ok) return user;
    if (!conversationId) return Err(new Error("\u041D\u0435 \u0443\u043A\u0430\u0437\u0430\u043D\u0430 \u0433\u0440\u0443\u043F\u043F\u0430."));
    const name = String(username ?? "").trim().replace(/^@/, "");
    if (!name) return Ok({ cancelled: true });
    return this.exclusive(`group-transfer:${conversationId}`, async () => {
      const { data: profile, error: pe } = await this.#requireClient().from("profiles").select("id,username").eq("username", name).maybeSingle();
      if (pe) return Err(pe);
      if (!isRecord(profile)) return Err(new Error("\u041F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u044C \u043D\u0435 \u043D\u0430\u0439\u0434\u0435\u043D."));
      if (!skipConfirm && !this.confirm(`\u041F\u0435\u0440\u0435\u0434\u0430\u0442\u044C \u0432\u043B\u0430\u0434\u0435\u043D\u0438\u0435 \u0433\u0440\u0443\u043F\u043F\u0435 \u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u044E @${String(profile.username ?? name)}? \u042D\u0442\u043E \u0434\u0435\u0439\u0441\u0442\u0432\u0438\u0435 \u043D\u0435\u043B\u044C\u0437\u044F \u043E\u0442\u043C\u0435\u043D\u0438\u0442\u044C \u0430\u0432\u0442\u043E\u043C\u0430\u0442\u0438\u0447\u0435\u0441\u043A\u0438.`)) {
        return Ok({ cancelled: true });
      }
      const { error } = await this.#requireClient().rpc("rim_group_transfer_owner", {
        p_conversation_id: conversationId,
        p_new_owner_id: profile.id
      });
      if (error) return Err(error);
      await this.#runUiEffect("owner-transfer.close", () => this.closeModal?.(), { conversationId });
      await this.#runUiEffect("owner-transfer.open", () => this.openConversation(conversationId), { conversationId });
      return Ok(true);
    });
  }
  async joinByInvite(code) {
    const user = this.#requireUser();
    if (!user.ok) return user;
    const value = String(code ?? "").trim();
    if (!value) return Ok({ cancelled: true });
    return this.exclusive(`group-join-invite:${value}`, async () => {
      const { data, error } = await this.#requireClient().rpc("rim_group_join_invite", { p_code: value });
      if (error) return Err(error);
      await this.#runUiEffect("invite.join.reload", () => this.reloadConversations(), { conversationId: data || null });
      if (typeof data === "string" && data) await this.#runUiEffect("invite.join.open", () => this.openConversation(data), { conversationId: data });
      return Ok(data);
    });
  }
}
export {
  GroupCommandService
};
