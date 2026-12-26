const PUBLIC_PROFILE_FIELDS = Object.freeze([
  "id",
  "username",
  "display_name",
  "avatar_url",
  "avatar_path",
  "bio",
  "name_color",
  "cover_path",
  "profile_visibility",
  "show_online"
]);
function isRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function normalizePublicProfile(row) {
  if (!isRecord(row) || !row.id) return null;
  const profile = {};
  for (const field of PUBLIC_PROFILE_FIELDS) {
    if (Object.prototype.hasOwnProperty.call(row, field)) profile[field] = row[field];
  }
  profile.id = String(row.id);
  return profile;
}
function peerIdFor(chat) {
  const peer = chat?.other_profile || chat?.peer_profile || chat?.other_user || null;
  const value = peer?.id || chat?.peer_user_id || chat?.other_user_id;
  return value == null ? "" : String(value);
}
class ProfileRealtimeController {
  client;
  getUser;
  getConversations;
  getActiveConversation;
  getMessages;
  conversationList;
  conversationShell;
  avatarUrlFor;
  applyPeerAvatar;
  getHeaderSequence;
  document;
  window;
  logger;
  channels = /* @__PURE__ */ new Map();
  disposed = false;
  localProfileHandler;
  focusHandler;
  constructor({
    client,
    getUser = () => null,
    getConversations = () => [],
    getActiveConversation = () => null,
    getMessages = () => [],
    conversationList = null,
    conversationShell = null,
    avatarUrlFor: _avatarUrlFor = async () => null,
    applyPeerAvatar = null,
    getHeaderSequence = () => 0,
    documentRef = globalThis.document,
    windowRef = globalThis.window,
    logger = null
  } = {}) {
    this.client = client;
    this.getUser = getUser;
    this.getConversations = getConversations;
    this.getActiveConversation = getActiveConversation;
    this.getMessages = getMessages;
    this.conversationList = conversationList;
    this.conversationShell = conversationShell;
    this.avatarUrlFor = _avatarUrlFor;
    this.applyPeerAvatar = applyPeerAvatar;
    this.getHeaderSequence = getHeaderSequence;
    this.document = documentRef;
    this.window = windowRef;
    this.logger = logger;
    this.localProfileHandler = (event) => {
      const detail = event?.detail;
      if (detail?.profile) this.applyProfile(detail.profile);
    };
    this.focusHandler = () => {
      if (this.disposed) return;
      void Promise.resolve(this.conversationList?.refresh?.({ resolvePeers: true })).catch(
        (error) => this.warn("profiles.focus.refresh.failed", error)
      );
      void this.sync();
    };
  }
  warn(event, error, context = {}) {
    try {
      this.logger?.warn?.(event, {
        ...context,
        message: error instanceof Error ? error.message : String(error)
      });
    } catch {
    }
  }
  start() {
    if (this.disposed) return;
    this.window?.addEventListener?.("rim:profile-updated", this.localProfileHandler);
    this.window?.addEventListener?.("focus", this.focusHandler);
    void this.sync();
  }
  desiredProfileIds() {
    const ids = /* @__PURE__ */ new Set();
    const ownId = this.getUser()?.id;
    if (ownId) ids.add(String(ownId));
    for (const chat of this.getConversations() || []) {
      if (chat?.type === "direct") {
        const id = peerIdFor(chat);
        if (id) ids.add(id);
      }
      for (const member of chat?.members || chat?.member_profiles || []) {
        const id = member?.id || member?.user_id;
        if (id) ids.add(String(id));
      }
    }
    const active = this.getActiveConversation();
    if (active?.type === "direct") {
      const id = peerIdFor(active);
      if (id) ids.add(id);
    }
    for (const message of this.getMessages() || []) {
      if (message?.sender_id) ids.add(String(message.sender_id));
    }
    return [...ids].filter((id) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)).sort();
  }
  async sync() {
    if (this.disposed || !this.client?.channel) return;
    const userId = String(this.getUser()?.id || "");
    if (!userId) {
      await this.removeAllChannels();
      return;
    }
    const ids = this.desiredProfileIds();
    const desired = /* @__PURE__ */ new Map();
    for (let index = 0; index < ids.length; index += 40) {
      const chunk = ids.slice(index, index + 40);
      const key = chunk.join(",");
      desired.set(key, {
        chunk,
        topic: "rim-profiles-" + userId.slice(0, 8) + "-" + index / 40
      });
    }
    for (const [key, channel] of this.channels) {
      if (desired.has(key)) continue;
      this.channels.delete(key);
      try {
        Promise.resolve(this.client.removeChannel?.(channel)).catch(
          (error) => this.warn("profiles.realtime.remove.failed", error)
        );
      } catch (error) {
        this.warn("profiles.realtime.remove.failed", error);
      }
    }
    for (const [key, value] of desired) {
      if (this.channels.has(key)) continue;
      let channel;
      try {
        channel = this.client.channel(value.topic).on("postgres_changes", {
          event: "UPDATE",
          schema: "public",
          table: "profiles",
          filter: "id=in.(" + value.chunk.join(",") + ")",
          select: [...PUBLIC_PROFILE_FIELDS]
        }, (payload) => {
          if (this.disposed || this.channels.get(key) !== channel) return;
          const profile = normalizePublicProfile(payload?.new);
          if (profile) this.applyProfile(profile);
        }).subscribe((status) => {
          if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
            this.warn("profiles.realtime.status", status, { status, profileCount: value.chunk.length });
          }
        });
        this.channels.set(key, channel);
      } catch (error) {
        this.warn("profiles.realtime.subscribe.failed", error);
      }
    }
  }
  applyProfile(row) {
    const profile = normalizePublicProfile(row);
    if (!profile || this.disposed) return false;
    const id = profile.id;
    const updateConversation = (chat) => {
      if (!chat || peerIdFor(chat) !== id) return false;
      const merged = {
        ...chat.other_profile || chat.peer_profile || chat.other_user || {},
        ...profile
      };
      delete merged.last_seen_at;
      chat.other_profile = merged;
      if (chat.peer_profile) chat.peer_profile = merged;
      if (chat.other_user) chat.other_user = merged;
      return true;
    };
    for (const chat of this.getConversations() || []) updateConversation(chat);
    const active = this.getActiveConversation();
    const activeUpdated = updateConversation(active);
    try {
      Promise.resolve(this.conversationList?.refresh?.({ resolvePeers: false })).catch(
        (error) => this.warn("profiles.list.refresh.failed", error)
      );
    } catch {
    }
    try {
      this.window?.__rimMessageListRenderer?.updateProfile?.(profile);
    } catch {
    }
    if (activeUpdated && active) {
      try {
        this.conversationShell?.paintProvisionalHeader?.(active);
      } catch {
      }
      const avatar = this.document?.getElementById?.("chatHeadAvatar");
      if (avatar && this.applyPeerAvatar) {
        try {
          Promise.resolve(this.applyPeerAvatar(
            avatar,
            profile,
            String(profile.display_name || profile.username || "\u041F"),
            this.getHeaderSequence()
          )).catch((error) => this.warn("profiles.header.avatar.failed", error));
        } catch (error) {
          this.warn("profiles.header.avatar.failed", error);
        }
      }
    }
    try {
      const EventCtor = this.window?.CustomEvent || globalThis.CustomEvent;
      if (EventCtor) this.window?.dispatchEvent?.(
        new EventCtor("rim:peer-profile-updated", { detail: { profile } })
      );
    } catch {
    }
    return true;
  }
  async removeAllChannels() {
    const channels = [...this.channels.values()];
    this.channels.clear();
    await Promise.all(channels.map(async (channel) => {
      try {
        await this.client?.removeChannel?.(channel);
      } catch (error) {
        this.warn("profiles.realtime.remove.failed", error);
      }
    }));
  }
  async dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.window?.removeEventListener?.("rim:profile-updated", this.localProfileHandler);
    this.window?.removeEventListener?.("focus", this.focusHandler);
    await this.removeAllChannels();
  }
}
export {
  ProfileRealtimeController
};
