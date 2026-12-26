import { Err, Ok } from "../core/result.js";
import { validateUsername } from "../domain/username.js";
function readConversationId(data) {
  if (typeof data === "string" && data.trim()) return data;
  if (typeof data === "object" && data !== null && "id" in data && typeof data.id === "string" && data.id.trim()) return data.id;
  return null;
}
class ComposeChatService {
  client;
  getUser;
  notify;
  prompt;
  reloadConversations;
  openConversation;
  startSecretWith;
  logger;
  inFlight;
  constructor({
    client,
    getUser,
    notify = () => {
    },
    prompt = globalThis.prompt?.bind(globalThis),
    reloadConversations = async () => {
    },
    openConversation = async () => {
    },
    startSecretWith = null,
    logger = null
  } = {}) {
    this.client = client;
    this.getUser = getUser;
    this.notify = notify;
    this.prompt = prompt || (() => null);
    this.reloadConversations = reloadConversations;
    this.openConversation = openConversation;
    this.startSecretWith = startSecretWith;
    this.logger = logger;
    this.inFlight = /* @__PURE__ */ new Set();
  }
  #isCurrentUser(userId) {
    return String(this.getUser?.()?.id ?? "") === userId;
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
  async newDirect() {
    const user = this.getUser?.();
    if (!user?.id) return Err(new Error("\u0422\u0440\u0435\u0431\u0443\u0435\u0442\u0441\u044F \u0432\u0445\u043E\u0434 \u0432 \u0420\u0418\u041C."));
    const currentUserId = String(user.id);
    const raw = this.prompt("\u0412\u0432\u0435\u0434\u0438 username \u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u044F \u0431\u0435\u0437 \u0441\u0438\u043C\u0432\u043E\u043B\u0430 @:");
    if (raw === null) return Ok({ cancelled: true });
    if (!this.#isCurrentUser(currentUserId)) return Err(new Error("\u0421\u0435\u0430\u043D\u0441 \u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u044F \u0438\u0437\u043C\u0435\u043D\u0438\u043B\u0441\u044F. \u041F\u043E\u0432\u0442\u043E\u0440\u0438\u0442\u0435 \u043E\u043F\u0435\u0440\u0430\u0446\u0438\u044E."));
    const parsed = validateUsername(raw);
    if (!parsed.ok) {
      if (!String(raw || "").trim()) return Ok({ cancelled: true });
      return Err(new Error(parsed.error));
    }
    const username = parsed.username;
    return this.exclusive(`direct:${currentUserId}:${username}`, async () => {
      const { data: profile, error } = await this.client.from("profiles").select("id,username,display_name").eq("username", username).maybeSingle();
      if (error) return Err(error);
      if (!this.#isCurrentUser(currentUserId)) return Err(new Error("\u0421\u0435\u0430\u043D\u0441 \u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u044F \u0438\u0437\u043C\u0435\u043D\u0438\u043B\u0441\u044F. \u041F\u043E\u0432\u0442\u043E\u0440\u0438\u0442\u0435 \u043E\u043F\u0435\u0440\u0430\u0446\u0438\u044E."));
      if (!profile) return Err(new Error("\u041F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u044C \u043D\u0435 \u043D\u0430\u0439\u0434\u0435\u043D."));
      if (String(profile.id) === currentUserId) return Err(new Error("\u041D\u0435\u043B\u044C\u0437\u044F \u0441\u043E\u0437\u0434\u0430\u0442\u044C \u043F\u0435\u0440\u0435\u043F\u0438\u0441\u043A\u0443 \u0441 \u0441\u0430\u043C\u0438\u043C \u0441\u043E\u0431\u043E\u0439."));
      const { data, error: rpcError } = await this.client.rpc("start_direct_chat", { other_user: profile.id });
      if (rpcError) return Err(rpcError);
      if (!this.#isCurrentUser(currentUserId)) return Err(new Error("\u0421\u0435\u0430\u043D\u0441 \u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u044F \u0438\u0437\u043C\u0435\u043D\u0438\u043B\u0441\u044F. \u041F\u043E\u0432\u0442\u043E\u0440\u0438\u0442\u0435 \u043E\u043F\u0435\u0440\u0430\u0446\u0438\u044E."));
      const conversationId = readConversationId(data);
      if (!conversationId) return Err(new Error("Supabase \u043D\u0435 \u0432\u0435\u0440\u043D\u0443\u043B ID \u0434\u0438\u0430\u043B\u043E\u0433\u0430."));
      await this.reloadConversations();
      if (!this.#isCurrentUser(currentUserId)) return Err(new Error("\u0421\u0435\u0430\u043D\u0441 \u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u044F \u0438\u0437\u043C\u0435\u043D\u0438\u043B\u0441\u044F. \u041F\u043E\u0432\u0442\u043E\u0440\u0438\u0442\u0435 \u043E\u043F\u0435\u0440\u0430\u0446\u0438\u044E."));
      await this.openConversation(conversationId);
      return Ok(conversationId);
    });
  }
  async newSecretDirect() {
    const user = this.getUser?.();
    if (!user?.id) return Err(new Error("\u0422\u0440\u0435\u0431\u0443\u0435\u0442\u0441\u044F \u0432\u0445\u043E\u0434 \u0432 \u0420\u0418\u041C."));
    if (typeof this.startSecretWith !== "function") return Err(new Error("\u041C\u043E\u0434\u0443\u043B\u044C \u0441\u0435\u043A\u0440\u0435\u0442\u043D\u044B\u0445 \u0447\u0430\u0442\u043E\u0432 \u043F\u043E\u043A\u0430 \u043D\u0435\u0434\u043E\u0441\u0442\u0443\u043F\u0435\u043D."));
    const currentUserId = String(user.id);
    const raw = this.prompt("Username \u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u044F \u0434\u043B\u044F \u0441\u0435\u043A\u0440\u0435\u0442\u043D\u043E\u0433\u043E \u0447\u0430\u0442\u0430:");
    if (raw === null) return Ok({ cancelled: true });
    if (!this.#isCurrentUser(currentUserId)) return Err(new Error("\u0421\u0435\u0430\u043D\u0441 \u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u044F \u0438\u0437\u043C\u0435\u043D\u0438\u043B\u0441\u044F. \u041F\u043E\u0432\u0442\u043E\u0440\u0438\u0442\u0435 \u043E\u043F\u0435\u0440\u0430\u0446\u0438\u044E."));
    const parsed = validateUsername(raw);
    if (!parsed.ok) {
      if (!String(raw || "").trim()) return Ok({ cancelled: true });
      return Err(new Error(parsed.error));
    }
    const username = parsed.username;
    return this.exclusive(`secret-direct:${currentUserId}:${username}`, async () => {
      const { data: profile, error } = await this.client.from("profiles").select("id,username").eq("username", username).maybeSingle();
      if (error) return Err(error);
      if (!this.#isCurrentUser(currentUserId)) return Err(new Error("\u0421\u0435\u0430\u043D\u0441 \u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u044F \u0438\u0437\u043C\u0435\u043D\u0438\u043B\u0441\u044F. \u041F\u043E\u0432\u0442\u043E\u0440\u0438\u0442\u0435 \u043E\u043F\u0435\u0440\u0430\u0446\u0438\u044E."));
      if (!profile) return Err(new Error("\u041F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u044C \u043D\u0435 \u043D\u0430\u0439\u0434\u0435\u043D."));
      if (String(profile.id) === currentUserId) return Err(new Error("\u041D\u0435\u043B\u044C\u0437\u044F \u0441\u043E\u0437\u0434\u0430\u0442\u044C \u0441\u0435\u043A\u0440\u0435\u0442\u043D\u044B\u0439 \u0447\u0430\u0442 \u0441 \u0441\u0430\u043C\u0438\u043C \u0441\u043E\u0431\u043E\u0439."));
      const result = await this.startSecretWith(profile.id);
      if (!result.ok) return Err(result.error || new Error("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u0441\u043E\u0437\u0434\u0430\u0442\u044C \u0441\u0435\u043A\u0440\u0435\u0442\u043D\u044B\u0439 \u0447\u0430\u0442."));
      if (!this.#isCurrentUser(currentUserId)) return Err(new Error("\u0421\u0435\u0430\u043D\u0441 \u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u044F \u0438\u0437\u043C\u0435\u043D\u0438\u043B\u0441\u044F. \u041F\u043E\u0432\u0442\u043E\u0440\u0438\u0442\u0435 \u043E\u043F\u0435\u0440\u0430\u0446\u0438\u044E."));
      return Ok(result.value);
    });
  }
}
export {
  ComposeChatService
};
