import { Err } from "../core/result.js";
import { validateUsername } from "../domain/username.js";
import { normalizeChannelHandle } from "../domain/channel.js";
const KINDS = /* @__PURE__ */ new Set(["group", "channel"]);
const VISIBILITIES = /* @__PURE__ */ new Set(["public", "private", "secret"]);
class CommunityCreationService {
  groupCommands;
  channelCommands;
  constructor({ groupCommands, channelCommands } = {}) {
    this.groupCommands = groupCommands;
    this.channelCommands = channelCommands;
  }
  async create({
    kind,
    visibility = "private",
    title,
    description = "",
    username = null,
    memberUsernames = [],
    avatarFile = null
  } = {}) {
    if (typeof kind !== "string" || !KINDS.has(kind)) return Err(new Error("\u0412\u044B\u0431\u0435\u0440\u0438\u0442\u0435: \u0433\u0440\u0443\u043F\u043F\u0430 \u0438\u043B\u0438 \u043A\u0430\u043D\u0430\u043B."));
    if (!VISIBILITIES.has(visibility)) return Err(new Error("\u0412\u044B\u0431\u0435\u0440\u0438\u0442\u0435 \u043F\u0443\u0431\u043B\u0438\u0447\u043D\u044B\u0439, \u0447\u0430\u0441\u0442\u043D\u044B\u0439 \u0438\u043B\u0438 \u0441\u0435\u043A\u0440\u0435\u0442\u043D\u044B\u0439 \u0434\u043E\u0441\u0442\u0443\u043F."));
    if (kind === "group") {
      if (!this.groupCommands?.create) return Err(new Error("\u0421\u0435\u0440\u0432\u0438\u0441 \u0441\u043E\u0437\u0434\u0430\u043D\u0438\u044F \u0433\u0440\u0443\u043F\u043F \u043D\u0435 \u043F\u043E\u0434\u043A\u043B\u044E\u0447\u0451\u043D."));
      const supplied = (Array.isArray(memberUsernames) ? memberUsernames : []).map((value) => String(value ?? "").trim()).filter(Boolean);
      const parsed = supplied.map((value) => validateUsername(value));
      if (parsed.some((item) => !item.ok)) {
        return Err(new Error("Username \u0443\u0447\u0430\u0441\u0442\u043D\u0438\u043A\u043E\u0432: 3\u201324 \u0441\u0438\u043C\u0432\u043E\u043B\u0430, \u043B\u0430\u0442\u0438\u043D\u0438\u0446\u0430, \u0446\u0438\u0444\u0440\u044B \u0438 _."));
      }
      const names = [...new Set(parsed.map((item) => item.username))];
      if (names.length > 49) return Err(new Error("\u041C\u0430\u043A\u0441\u0438\u043C\u0443\u043C 49 \u043F\u0440\u0438\u0433\u043B\u0430\u0448\u0451\u043D\u043D\u044B\u0445 \u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u0435\u0439."));
      return this.groupCommands.create({
        title,
        memberUsernames: names,
        isPublic: visibility === "public",
        isSecret: visibility === "secret",
        avatarFile
      });
    }
    if (!this.channelCommands?.create) return Err(new Error("\u0421\u0435\u0440\u0432\u0438\u0441 \u0441\u043E\u0437\u0434\u0430\u043D\u0438\u044F \u043A\u0430\u043D\u0430\u043B\u043E\u0432 \u043D\u0435 \u043F\u043E\u0434\u043A\u043B\u044E\u0447\u0451\u043D."));
    let normalizedUsername = null;
    if (username != null && String(username).trim()) {
      const parsed = normalizeChannelHandle(username);
      if (!parsed.ok) return Err(new Error("\u0410\u0434\u0440\u0435\u0441 \u043A\u0430\u043D\u0430\u043B\u0430: " + parsed.error));
      normalizedUsername = parsed.value;
    }
    return this.channelCommands.create({
      title,
      description,
      username: normalizedUsername,
      isPublic: visibility === "public",
      isSecret: visibility === "secret",
      avatarFile
    });
  }
}
export {
  CommunityCreationService
};
