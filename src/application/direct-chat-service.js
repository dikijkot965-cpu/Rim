import { Err, Ok } from "../core/result.js";
class DirectChatService {
  client;
  getUser;
  notify;
  showProfile;
  reloadConversations;
  openConversation;
  logger;
  inFlight;
  constructor({
    client,
    getUser,
    notify = () => {
    },
    showProfile = null,
    reloadConversations = async () => {
    },
    openConversation = async () => {
    },
    logger = null
  } = {}) {
    this.client = client;
    this.getUser = getUser;
    this.notify = notify;
    this.showProfile = showProfile;
    this.reloadConversations = reloadConversations;
    this.openConversation = openConversation;
    this.logger = logger;
    this.inFlight = /* @__PURE__ */ new Set();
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
  #isCurrentUser(userId) {
    return String(this.getUser?.()?.id ?? "") === userId;
  }
  async findByUsername(username) {
    const name = String(username ?? "").trim().replace(/^@/, "").toLowerCase();
    if (!name) return Err(new Error("\u0423\u043A\u0430\u0436\u0438\u0442\u0435 username."));
    return this.exclusive(`find:${name}`, async () => {
      const client = this.client;
      if (!client) return Err(new Error("\u0421\u0435\u0440\u0432\u0438\u0441 \u043F\u0435\u0440\u0435\u043F\u0438\u0441\u043E\u043A \u043D\u0435\u0434\u043E\u0441\u0442\u0443\u043F\u0435\u043D."));
      const { data, error } = await client.from("profiles").select("id,username,display_name,bio,avatar_url,avatar_path,show_online").eq("username", name).maybeSingle();
      if (error) return Err(error);
      if (!data) return Err(new Error("\u041F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u044C \u043D\u0435 \u043D\u0430\u0439\u0434\u0435\u043D."));
      if (data.avatar_path && !data.avatar_url && client.storage) {
        try {
          const { data: signed } = await client.storage.from("avatars").createSignedUrl(data.avatar_path, 3600);
          if (signed?.signedUrl) data.avatar_url = signed.signedUrl;
        } catch {
        }
      }
      try {
        this.showProfile?.(data);
      } catch (error2) {
        this.logger?.warn?.("profile.show.failed", { message: error2 instanceof Error ? error2.message : String(error2) });
      }
      return Ok(data);
    });
  }
  async startSecretWith(userId) {
    const user = this.getUser?.();
    if (!user?.id) return Err(new Error("\u0422\u0440\u0435\u0431\u0443\u0435\u0442\u0441\u044F \u0432\u0445\u043E\u0434 \u0432 \u0420\u0418\u041C."));
    const currentUserId = String(user.id);
    const targetUserId = String(userId ?? "");
    if (!targetUserId || targetUserId === currentUserId) return Err(new Error("\u041D\u0435\u043B\u044C\u0437\u044F \u0441\u043E\u0437\u0434\u0430\u0442\u044C \u0441\u0435\u043A\u0440\u0435\u0442\u043D\u044B\u0439 \u0447\u0430\u0442 \u0441 \u0441\u0430\u043C\u0438\u043C \u0441\u043E\u0431\u043E\u0439."));
    return this.exclusive(`secret:${currentUserId}:${targetUserId}`, async () => {
      const client = this.client;
      if (!client) return Err(new Error("\u0421\u0435\u0440\u0432\u0438\u0441 \u043F\u0435\u0440\u0435\u043F\u0438\u0441\u043E\u043A \u043D\u0435\u0434\u043E\u0441\u0442\u0443\u043F\u0435\u043D."));
      const { data, error } = await client.rpc("rim_create_secret_direct_chat", { p_other_user: targetUserId });
      if (error) return Err(error);
      if (!this.#isCurrentUser(currentUserId)) return Err(new Error("\u0421\u0435\u0430\u043D\u0441 \u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u044F \u0438\u0437\u043C\u0435\u043D\u0438\u043B\u0441\u044F. \u041F\u043E\u0432\u0442\u043E\u0440\u0438\u0442\u0435 \u043E\u043F\u0435\u0440\u0430\u0446\u0438\u044E."));
      const conversationId = typeof data === "string" ? data : typeof data === "object" && data !== null && "id" in data && typeof data.id === "string" ? data.id : null;
      if (!conversationId?.trim()) return Err(new Error("Supabase \u043D\u0435 \u0432\u0435\u0440\u043D\u0443\u043B ID \u0441\u0435\u043A\u0440\u0435\u0442\u043D\u043E\u0433\u043E \u0434\u0438\u0430\u043B\u043E\u0433\u0430."));
      await this.reloadConversations();
      if (!this.#isCurrentUser(currentUserId)) return Err(new Error("\u0421\u0435\u0430\u043D\u0441 \u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u044F \u0438\u0437\u043C\u0435\u043D\u0438\u043B\u0441\u044F. \u041F\u043E\u0432\u0442\u043E\u0440\u0438\u0442\u0435 \u043E\u043F\u0435\u0440\u0430\u0446\u0438\u044E."));
      await this.openConversation(conversationId);
      return Ok(conversationId);
    });
  }
  async startWith(userId) {
    const user = this.getUser?.();
    if (!user?.id) return Err(new Error("\u0422\u0440\u0435\u0431\u0443\u0435\u0442\u0441\u044F \u0432\u0445\u043E\u0434 \u0432 \u0420\u0418\u041C."));
    const currentUserId = String(user.id);
    const targetUserId = String(userId ?? "");
    if (!targetUserId) return Err(new Error("\u041D\u0435 \u0443\u043A\u0430\u0437\u0430\u043D \u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u044C."));
    if (targetUserId === currentUserId) return Err(new Error("\u041D\u0435\u043B\u044C\u0437\u044F \u043D\u0430\u0447\u0430\u0442\u044C \u0447\u0430\u0442 \u0441 \u0441\u0430\u043C\u0438\u043C \u0441\u043E\u0431\u043E\u0439."));
    return this.exclusive(`start:${currentUserId}:${targetUserId}`, async () => {
      const client = this.client;
      if (!client) return Err(new Error("\u0421\u0435\u0440\u0432\u0438\u0441 \u043F\u0435\u0440\u0435\u043F\u0438\u0441\u043E\u043A \u043D\u0435\u0434\u043E\u0441\u0442\u0443\u043F\u0435\u043D."));
      const { data, error } = await client.rpc("start_direct_chat", { other_user: targetUserId });
      if (error) return Err(error);
      if (!this.#isCurrentUser(currentUserId)) return Err(new Error("\u0421\u0435\u0430\u043D\u0441 \u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u044F \u0438\u0437\u043C\u0435\u043D\u0438\u043B\u0441\u044F. \u041F\u043E\u0432\u0442\u043E\u0440\u0438\u0442\u0435 \u043E\u043F\u0435\u0440\u0430\u0446\u0438\u044E."));
      const conversationId = typeof data === "string" ? data : typeof data === "object" && data !== null && "id" in data && typeof data.id === "string" ? data.id : null;
      if (!conversationId?.trim()) return Err(new Error("Supabase \u043D\u0435 \u0432\u0435\u0440\u043D\u0443\u043B ID \u0434\u0438\u0430\u043B\u043E\u0433\u0430."));
      await this.reloadConversations();
      if (!this.#isCurrentUser(currentUserId)) return Err(new Error("\u0421\u0435\u0430\u043D\u0441 \u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u044F \u0438\u0437\u043C\u0435\u043D\u0438\u043B\u0441\u044F. \u041F\u043E\u0432\u0442\u043E\u0440\u0438\u0442\u0435 \u043E\u043F\u0435\u0440\u0430\u0446\u0438\u044E."));
      await this.openConversation(conversationId);
      return Ok(conversationId);
    });
  }
}
export {
  DirectChatService
};
