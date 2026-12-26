import { Err, Ok } from "../core/result.js";
function toError(value) {
  if (value instanceof Error) return value;
  if (value && typeof value === "object" && "message" in value) {
    return new Error(String(value.message));
  }
  return new Error("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u0432\u044B\u043F\u043E\u043B\u043D\u0438\u0442\u044C \u043E\u043F\u0435\u0440\u0430\u0446\u0438\u044E \u0441 \u0447\u0451\u0440\u043D\u044B\u043C \u0441\u043F\u0438\u0441\u043A\u043E\u043C.");
}
function isDuplicateError(error) {
  return error.code === "23505" || String(error.message || "").toLowerCase().includes("duplicate");
}
class BlockListService {
  client;
  getUser;
  notify;
  showModal;
  prompt;
  window;
  logger;
  inFlight = /* @__PURE__ */ new Set();
  boundModalRoot = null;
  handleModalAction = (event) => {
    const button = event.target?.closest?.("[data-rim-block-action]");
    if (!button) return;
    const action = button.dataset?.rimBlockAction;
    if (action === "remove") void this.remove(button.dataset?.userId || "");
    else if (action === "add") void this.promptAdd();
    else if (action === "close") this.window?.closeModal?.();
  };
  constructor({
    client,
    getUser,
    notify = () => {
    },
    showModal = null,
    prompt = globalThis.prompt?.bind(globalThis) || (() => null),
    windowRef = globalThis.window,
    logger = null
  } = {}) {
    this.client = client;
    this.getUser = getUser;
    this.notify = notify;
    this.window = windowRef;
    this.showModal = showModal || ((html) => this.window?.showModal?.(html));
    this.prompt = prompt || (() => null);
    this.logger = logger;
  }
  async exclusive(key, operation) {
    if (this.inFlight.has(key)) return Err(new Error("\u041E\u043F\u0435\u0440\u0430\u0446\u0438\u044F \u0443\u0436\u0435 \u0432\u044B\u043F\u043E\u043B\u043D\u044F\u0435\u0442\u0441\u044F."));
    this.inFlight.add(key);
    try {
      return await operation();
    } catch (error) {
      this.logger?.warn?.("block-list.operation.failed", { message: toError(error).message });
      return Err(toError(error));
    } finally {
      this.inFlight.delete(key);
    }
  }
  escape(value) {
    return String(value ?? "").replace(/[&<>"']/g, (ch) => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;"
    })[ch] || ch);
  }
  show(html) {
    this.showModal(html);
    const root = this.window?.document?.getElementById?.("modalRoot") || null;
    if (root !== this.boundModalRoot) {
      this.boundModalRoot?.removeEventListener?.("click", this.handleModalAction);
      this.boundModalRoot = root;
      this.boundModalRoot?.addEventListener?.("click", this.handleModalAction);
    }
  }
  dispose() {
    this.boundModalRoot?.removeEventListener?.("click", this.handleModalAction);
    this.boundModalRoot = null;
  }
  async list() {
    const user = this.getUser?.();
    if (!user?.id) return Err(new Error("\u0422\u0440\u0435\u0431\u0443\u0435\u0442\u0441\u044F \u0432\u0445\u043E\u0434 \u0432 \u0420\u0418\u041C."));
    if (!this.client) return Err(new Error("\u0421\u0435\u0440\u0432\u0438\u0441 \u0447\u0451\u0440\u043D\u043E\u0433\u043E \u0441\u043F\u0438\u0441\u043A\u0430 \u0432\u0440\u0435\u043C\u0435\u043D\u043D\u043E \u043D\u0435\u0434\u043E\u0441\u0442\u0443\u043F\u0435\u043D."));
    try {
      const { data, error } = await this.client.from("user_blocks").select("blocked_id,created_at").eq("blocker_id", user.id).order("created_at", { ascending: false });
      if (error) return Err(error);
      const rows = data || [];
      const ids = [...new Set(rows.map((row) => row.blocked_id).filter((id) => Boolean(id)))];
      let profiles = [];
      if (ids.length) {
        const response = await this.client.from("profiles").select("id,username,display_name").in("id", ids);
        if (response.error) return Err(response.error);
        profiles = response.data || [];
      }
      const map = Object.fromEntries(profiles.map((profile) => [profile.id, profile]));
      return Ok({ rows, profiles: map });
    } catch (error) {
      this.logger?.warn?.("block-list.list.failed", { message: toError(error).message });
      return Err(toError(error));
    }
  }
  async open() {
    const result = await this.list();
    if (!result.ok) {
      this.notify(result.error?.message || "\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u0437\u0430\u0433\u0440\u0443\u0437\u0438\u0442\u044C \u0447\u0451\u0440\u043D\u044B\u0439 \u0441\u043F\u0438\u0441\u043E\u043A");
      return result;
    }
    const { rows, profiles } = result.value;
    const body = rows.map((row) => {
      const profile = profiles[row.blocked_id] || { id: row.blocked_id };
      const id = this.escape(row.blocked_id);
      const name = this.escape(profile.display_name || profile.username || "\u041F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u044C");
      const username = this.escape(profile.username || "");
      return `<div class="settings-row"><span>${name} <small>@${username}</small></span>
        <button class="action-btn" type="button" data-rim-block-action="remove" data-user-id="${id}">\u0420\u0430\u0437\u0431\u043B\u043E\u043A\u0438\u0440\u043E\u0432\u0430\u0442\u044C</button></div>`;
    }).join("") || '<div class="empty-state">\u0421\u043F\u0438\u0441\u043E\u043A \u043F\u0443\u0441\u0442.</div>';
    try {
      this.show(`<h2 class="modal-title">\u0417\u0430\u0431\u043B\u043E\u043A\u0438\u0440\u043E\u0432\u0430\u043D\u043D\u044B\u0435 \u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u0438</h2>
      <button class="primary-btn" style="width:100%" type="button" data-rim-block-action="add">\uFF0B \u0417\u0430\u0431\u043B\u043E\u043A\u0438\u0440\u043E\u0432\u0430\u0442\u044C \u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u044F</button>
      ${body}
      <button class="action-btn" style="width:100%" type="button" data-rim-block-action="close">\u0417\u0430\u043A\u0440\u044B\u0442\u044C</button>`);
    } catch (error) {
      this.logger?.warn?.("block-list.modal.failed", { message: toError(error).message });
      const failure = Err(toError(error));
      this.notify(failure.error.message);
      return failure;
    }
    return result;
  }
  async addByUsername(username) {
    const user = this.getUser?.();
    if (!user?.id) return Err(new Error("\u0422\u0440\u0435\u0431\u0443\u0435\u0442\u0441\u044F \u0432\u0445\u043E\u0434 \u0432 \u0420\u0418\u041C."));
    if (!this.client) return Err(new Error("\u0421\u0435\u0440\u0432\u0438\u0441 \u0447\u0451\u0440\u043D\u043E\u0433\u043E \u0441\u043F\u0438\u0441\u043A\u0430 \u0432\u0440\u0435\u043C\u0435\u043D\u043D\u043E \u043D\u0435\u0434\u043E\u0441\u0442\u0443\u043F\u0435\u043D."));
    const name = String(username ?? "").trim().replace(/^@/, "");
    if (!name) return Ok({ cancelled: true });
    return this.exclusive(`block:${name}`, async () => {
      const { data: profile, error } = await this.client.from("profiles").select("id,username").eq("username", name).maybeSingle();
      if (error) return Err(error);
      if (!profile) return Err(new Error("\u041F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u044C \u043D\u0435 \u043D\u0430\u0439\u0434\u0435\u043D."));
      if (String(profile.id) === String(user.id)) {
        return Err(new Error("\u041D\u0435\u043B\u044C\u0437\u044F \u0437\u0430\u0431\u043B\u043E\u043A\u0438\u0440\u043E\u0432\u0430\u0442\u044C \u0441\u043E\u0431\u0441\u0442\u0432\u0435\u043D\u043D\u044B\u0439 \u0430\u043A\u043A\u0430\u0443\u043D\u0442."));
      }
      const { error: insertError } = await this.client.from("user_blocks").insert({
        blocker_id: user.id,
        blocked_id: profile.id
      });
      if (insertError && !isDuplicateError(insertError)) return Err(insertError);
      return this.open();
    });
  }
  async remove(blockedId) {
    const user = this.getUser?.();
    if (!user?.id) return Err(new Error("\u0422\u0440\u0435\u0431\u0443\u0435\u0442\u0441\u044F \u0432\u0445\u043E\u0434 \u0432 \u0420\u0418\u041C."));
    if (!this.client) return Err(new Error("\u0421\u0435\u0440\u0432\u0438\u0441 \u0447\u0451\u0440\u043D\u043E\u0433\u043E \u0441\u043F\u0438\u0441\u043A\u0430 \u0432\u0440\u0435\u043C\u0435\u043D\u043D\u043E \u043D\u0435\u0434\u043E\u0441\u0442\u0443\u043F\u0435\u043D."));
    if (!blockedId) return Err(new Error("\u041D\u0435 \u0443\u043A\u0430\u0437\u0430\u043D \u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u044C."));
    return this.exclusive(`unblock:${blockedId}`, async () => {
      const { error } = await this.client.from("user_blocks").delete().eq("blocker_id", user.id).eq("blocked_id", blockedId);
      if (error) return Err(error);
      return this.open();
    });
  }
  async promptAdd() {
    let name;
    try {
      name = this.prompt("Username \u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u044F \u0434\u043B\u044F \u0431\u043B\u043E\u043A\u0438\u0440\u043E\u0432\u043A\u0438:");
    } catch (error) {
      return Err(toError(error));
    }
    if (name === null) return Ok({ cancelled: true });
    return this.addByUsername(name);
  }
}
export {
  BlockListService
};
