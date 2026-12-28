import { Err, Ok } from "../../core/result.js";
const DEFAULT_GROUP_DIRECTORY_LIMIT = 100;
const MAX_GROUP_DIRECTORY_OFFSET = 1e4;
function isRecord(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}
function securityFlagIsTrue(value) {
  if (value == null || value === false || value === 0) return false;
  if (typeof value === "string") {
    return !["", "false", "0", "f", "no", "off"].includes(value.trim().toLowerCase());
  }
  return true;
}
class GroupDirectoryRepository {
  client;
  limit;
  constructor(client = void 0, { limit = DEFAULT_GROUP_DIRECTORY_LIMIT } = {}) {
    this.client = client;
    const parsed = Number(limit);
    this.limit = Number.isFinite(parsed) ? Math.min(DEFAULT_GROUP_DIRECTORY_LIMIT, Math.max(1, Math.trunc(parsed))) : DEFAULT_GROUP_DIRECTORY_LIMIT;
  }
  async getDirectory(userId, { search = "", offset = 0 } = {}) {
    if (!String(userId ?? "").trim()) return Err(new Error("\u0414\u043B\u044F \u043A\u0430\u0442\u0430\u043B\u043E\u0433\u0430 \u0433\u0440\u0443\u043F\u043F \u0442\u0440\u0435\u0431\u0443\u0435\u0442\u0441\u044F \u0432\u0445\u043E\u0434 \u0432 \u0420\u0418\u041C."));
    try {
      if (!this.client || typeof this.client.rpc !== "function") throw new Error("Group directory RPC client is unavailable.");
      const normalizedOffset = Math.min(MAX_GROUP_DIRECTORY_OFFSET, Math.max(0, Math.trunc(Number(offset) || 0)));
      const result = await this.client.rpc("rim_group_directory_list", {
        p_search: String(search || "").trim().slice(0, 120),
        p_limit: this.limit,
        p_offset: normalizedOffset
      });
      if (result.error) return Err(result.error);
      const rawGroups = Array.isArray(result.data) ? result.data : [];
      const groups = rawGroups.filter(
        (group) => isRecord(group) && typeof group.id === "string" && Boolean(group.id.trim()) && !securityFlagIsTrue(group.is_private) && !securityFlagIsTrue(group.is_secret) && !["pending", "required"].includes(String(group.e2e_mode || "off").trim().toLowerCase())
      );
      const joinedGroupIds = [...new Set(groups.filter((group) => group.is_member === true).map((group) => group.id))];
      const avatarPaths = [...new Set(groups.map((group) => group.avatar_path).filter((path) => typeof path === "string" && Boolean(path.trim())))];
      const avatarMap = /* @__PURE__ */ new Map();
      if (avatarPaths.length && this.client.storage) {
        try {
          const { data, error } = await this.client.storage.from("avatars").createSignedUrls(avatarPaths, 1800);
          if (!error && Array.isArray(data)) {
            for (const item of data) {
              if (typeof item?.path === "string" && typeof item.signedUrl === "string" && item.signedUrl) {
                avatarMap.set(item.path, item.signedUrl);
              }
            }
          }
        } catch {
        }
      }
      return Ok({
        groups: groups.map((group) => {
          const avatarUrl = group.avatar_path ? avatarMap.get(group.avatar_path) : void 0;
          return avatarUrl ? { ...group, avatar_url: avatarUrl } : group;
        }),
        joinedGroupIds,
        hasMore: rawGroups.length === this.limit && normalizedOffset + rawGroups.length < MAX_GROUP_DIRECTORY_OFFSET,
        nextOffset: Math.min(MAX_GROUP_DIRECTORY_OFFSET, normalizedOffset + rawGroups.length)
      });
    } catch (error) {
      return Err(error instanceof Error ? error : new Error(String(error || "\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u0437\u0430\u0433\u0440\u0443\u0437\u0438\u0442\u044C \u043A\u0430\u0442\u0430\u043B\u043E\u0433 \u0433\u0440\u0443\u043F\u043F.")));
    }
  }
}
export {
  GroupDirectoryRepository
};
