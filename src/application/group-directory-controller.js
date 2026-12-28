import { escapeHtml } from "../core/html.js";
function isRecord(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}
function normalizeTerm(value) {
  return String(value || "").trim().toLocaleLowerCase("ru");
}
function safeDateLabel(value) {
  if (!value) return "";
  const date = new Date(String(value));
  if (!Number.isFinite(date.getTime())) return "";
  return date.toLocaleDateString("ru-RU", { day: "numeric", month: "short", year: "numeric" });
}
function renderPublicGroupDirectory(groups, joinedIds = /* @__PURE__ */ new Set(), query = "") {
  const joined = joinedIds instanceof Set ? new Set(joinedIds) : new Set(Array.isArray(joinedIds) ? joinedIds.map(String) : []);
  const term = normalizeTerm(query);
  const rows = (Array.isArray(groups) ? groups : []).filter(
    (group) => isRecord(group) && (!term || `${String(group.title || "")} ${String(group.description || "")}`.toLocaleLowerCase("ru").includes(term))
  );
  if (!rows.length) {
    return '<div class="rim-group-directory-empty">' + (term ? "\u041F\u043E \u0437\u0430\u043F\u0440\u043E\u0441\u0443 \u043D\u0438\u0447\u0435\u0433\u043E \u043D\u0435 \u043D\u0430\u0439\u0434\u0435\u043D\u043E." : "\u041F\u0443\u0431\u043B\u0438\u0447\u043D\u044B\u0445 \u0433\u0440\u0443\u043F\u043F \u043F\u043E\u043A\u0430 \u043D\u0435\u0442.") + "</div>";
  }
  return rows.map((group) => {
    const groupId = String(group.id ?? "");
    const id = escapeHtml(groupId);
    const titleValue = String(group.title || "\u0413\u0440\u0443\u043F\u043F\u0430 \u0431\u0435\u0437 \u043D\u0430\u0437\u0432\u0430\u043D\u0438\u044F");
    const title = escapeHtml(titleValue);
    const description = escapeHtml(String(group.description || "\u041E\u043F\u0438\u0441\u0430\u043D\u0438\u0435 \u043F\u043E\u043A\u0430 \u043D\u0435 \u0434\u043E\u0431\u0430\u0432\u043B\u0435\u043D\u043E."));
    const isJoined = joined.has(groupId);
    const avatarUrl = typeof group.avatar_url === "string" ? group.avatar_url : "";
    const avatar = avatarUrl ? '<img src="' + escapeHtml(avatarUrl) + '" alt="" loading="lazy">' : "<span>" + escapeHtml(titleValue.trim().slice(0, 1).toLocaleUpperCase("ru") || "\u0413") + "</span>";
    const action = isJoined ? '<button type="button" class="action-btn" data-rgd-action="open" data-group-id="' + id + '">\u041E\u0442\u043A\u0440\u044B\u0442\u044C</button>' : '<button type="button" class="primary-btn" data-rgd-action="join" data-group-id="' + id + '">\u0412\u0441\u0442\u0443\u043F\u0438\u0442\u044C</button>';
    const created = safeDateLabel(group.created_at);
    return '<article class="rim-group-directory-card"><div class="rim-group-directory-avatar">' + avatar + '</div><div class="rim-group-directory-copy"><div class="rim-group-directory-title">' + title + '</div><div class="rim-group-directory-description">' + description + '</div><div class="rim-group-directory-meta">\u041F\u0443\u0431\u043B\u0438\u0447\u043D\u0430\u044F \u0433\u0440\u0443\u043F\u043F\u0430' + (created ? " \xB7 \u0421\u043E\u0437\u0434\u0430\u043D\u0430 " + escapeHtml(created) : "") + '</div></div><div class="rim-group-directory-actions">' + action + "</div></article>";
  }).join("");
}
class GroupDirectoryController {
  repository;
  groupCommands;
  getUser;
  notify;
  document;
  window;
  logger;
  groups = [];
  joinedIds = /* @__PURE__ */ new Set();
  query = "";
  offset = 0;
  hasMore = false;
  loading = false;
  errorMessage = "";
  sequence = 0;
  root = null;
  onInput;
  onClick;
  constructor({
    repository,
    groupCommands = null,
    getUser,
    notify = () => {
    },
    documentRef = globalThis.document,
    windowRef = globalThis.window,
    logger = null
  } = {}) {
    if (!repository) throw new TypeError("Group directory repository is required.");
    this.repository = repository;
    this.groupCommands = groupCommands;
    this.getUser = getUser;
    this.notify = notify;
    this.document = documentRef;
    this.window = windowRef;
    this.logger = logger;
    this.onInput = (event) => {
      const target = event.target;
      if (target?.matches?.("[data-rgd-search]")) {
        this.query = target.value || "";
        void this.load();
      }
    };
    this.onClick = (event) => {
      void this.handleClick(event).catch((error) => {
        this.warn("groups.directory.action_failed", { message: error instanceof Error ? error.message : String(error) });
        this.notify("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u0432\u044B\u043F\u043E\u043B\u043D\u0438\u0442\u044C \u0434\u0435\u0439\u0441\u0442\u0432\u0438\u0435 \u0441 \u0433\u0440\u0443\u043F\u043F\u043E\u0439. \u041F\u0440\u043E\u0432\u0435\u0440\u044C\u0442\u0435 \u0441\u043E\u0435\u0434\u0438\u043D\u0435\u043D\u0438\u0435.");
      });
    };
  }
  warn(event, fields) {
    try {
      this.logger?.warn?.(event, fields);
    } catch {
    }
  }
  async open() {
    this.dispose();
    const user = this.getUser?.();
    if (!user?.id) {
      this.notify("\u0414\u043B\u044F \u043F\u0440\u043E\u0441\u043C\u043E\u0442\u0440\u0430 \u043A\u0430\u0442\u0430\u043B\u043E\u0433\u0430 \u0433\u0440\u0443\u043F\u043F \u0432\u043E\u0439\u0434\u0438\u0442\u0435 \u0432 \u0420\u0418\u041C.");
      return false;
    }
    const shown = this.window?.showModal?.(
      '<section class="rim-group-directory" data-rim-group-directory aria-labelledby="rimGroupDirectoryTitle"><div class="rim-group-directory-header"><div><div class="rim-group-directory-kicker">\u0421\u041E\u041E\u0411\u0429\u0415\u0421\u0422\u0412\u0410 \u0420\u0418\u041C</div><h2 id="rimGroupDirectoryTitle">\u041A\u0430\u0442\u0430\u043B\u043E\u0433 \u0433\u0440\u0443\u043F\u043F</h2><p>\u041E\u0442\u043A\u0440\u044B\u0442\u044B\u0435 \u0441\u043E\u043E\u0431\u0449\u0435\u0441\u0442\u0432\u0430, \u0432 \u043A\u043E\u0442\u043E\u0440\u044B\u0435 \u043C\u043E\u0436\u043D\u043E \u0432\u0441\u0442\u0443\u043F\u0438\u0442\u044C.</p></div><button type="button" class="action-btn" data-rgd-action="close" aria-label="\u0417\u0430\u043A\u0440\u044B\u0442\u044C \u043A\u0430\u0442\u0430\u043B\u043E\u0433">\xD7</button></div><input class="field rim-group-directory-search" type="search" data-rgd-search maxlength="120" placeholder="\u041F\u043E\u0438\u0441\u043A \u043F\u043E \u043D\u0430\u0437\u0432\u0430\u043D\u0438\u044E \u0438 \u043E\u043F\u0438\u0441\u0430\u043D\u0438\u044E" autocomplete="off"><div class="rim-group-directory-list" data-rgd-list aria-live="polite"><div class="feature-small">\u0417\u0430\u0433\u0440\u0443\u0437\u043A\u0430 \u0433\u0440\u0443\u043F\u043F\u2026</div></div></section>'
    );
    if (shown === false || shown == null) {
      this.notify("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u043E\u0442\u043A\u0440\u044B\u0442\u044C \u043A\u0430\u0442\u0430\u043B\u043E\u0433 \u0433\u0440\u0443\u043F\u043F.");
      return false;
    }
    this.root = this.document?.querySelector?.("[data-rim-group-directory]") ?? null;
    if (!this.root) {
      this.window?.closeModal?.();
      this.notify("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u043F\u043E\u0434\u0433\u043E\u0442\u043E\u0432\u0438\u0442\u044C \u043A\u0430\u0442\u0430\u043B\u043E\u0433 \u0433\u0440\u0443\u043F\u043F.");
      return false;
    }
    this.root.addEventListener?.("input", this.onInput);
    this.root.addEventListener?.("click", this.onClick);
    await this.load();
    return true;
  }
  async load({ append = false } = {}) {
    if (append && (!this.hasMore || this.loading)) return [];
    const sequence = ++this.sequence;
    const list = this.root?.querySelector?.("[data-rgd-list]");
    if (!list) return [];
    if (!append) {
      this.offset = 0;
      this.hasMore = false;
      this.groups = [];
      this.joinedIds = /* @__PURE__ */ new Set();
    }
    this.loading = true;
    this.errorMessage = "";
    if (append) this.render();
    else list.innerHTML = '<div class="feature-small">\u0417\u0430\u0433\u0440\u0443\u0437\u043A\u0430 \u0433\u0440\u0443\u043F\u043F\u2026</div>';
    const requestOffset = append ? this.offset : 0;
    try {
      const user = this.getUser?.();
      if (!user?.id) throw new Error("\u0421\u0435\u0441\u0441\u0438\u044F \u0420\u0418\u041C \u0437\u0430\u0432\u0435\u0440\u0448\u0435\u043D\u0430. \u0412\u043E\u0439\u0434\u0438\u0442\u0435 \u0441\u043D\u043E\u0432\u0430.");
      const result = await this.repository.getDirectory(user.id, { search: this.query, offset: requestOffset });
      if (sequence !== this.sequence || !this.root) return [];
      if (!result.ok) throw result.error || new Error("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u0437\u0430\u0433\u0440\u0443\u0437\u0438\u0442\u044C \u0433\u0440\u0443\u043F\u043F\u044B.");
      const pageGroups = Array.isArray(result.value?.groups) ? [...result.value.groups] : [];
      if (append) {
        const byId = new Map(this.groups.map((group) => [String(group.id), group]));
        for (const group of pageGroups) byId.set(String(group.id), group);
        this.groups = [...byId.values()];
      } else {
        this.groups = pageGroups;
      }
      this.joinedIds = /* @__PURE__ */ new Set([
        ...this.joinedIds,
        ...(result.value?.joinedGroupIds || []).map(String)
      ]);
      this.offset = Number.isFinite(result.value?.nextOffset) ? result.value.nextOffset : requestOffset + pageGroups.length;
      this.hasMore = result.value?.hasMore === true;
      this.render();
      return pageGroups;
    } catch (error) {
      if (sequence !== this.sequence || !this.root) return [];
      this.warn("groups.directory.load_failed", { message: error instanceof Error ? error.message : String(error) });
      this.errorMessage = error instanceof Error ? error.message : isRecord(error) && typeof error.message === "string" ? error.message : "\u041A\u0430\u0442\u0430\u043B\u043E\u0433 \u0432\u0440\u0435\u043C\u0435\u043D\u043D\u043E \u043D\u0435\u0434\u043E\u0441\u0442\u0443\u043F\u0435\u043D.";
      if (append) this.render();
      else list.innerHTML = '<div class="rim-group-directory-empty">' + escapeHtml(this.errorMessage) + "</div>";
      return [];
    } finally {
      if (sequence === this.sequence) {
        this.loading = false;
        this.render();
      }
    }
  }
  render() {
    const list = this.root?.querySelector?.("[data-rgd-list]");
    if (list) {
      const cards = this.errorMessage && !this.groups.length ? "" : renderPublicGroupDirectory(this.groups, this.joinedIds, this.query);
      list.innerHTML = cards + (this.errorMessage ? '<div class="rim-group-directory-empty">' + escapeHtml(this.errorMessage) + "</div>" : "") + (this.hasMore ? '<button type="button" class="action-btn rim-group-directory-more" data-rgd-action="more"' + (this.loading ? ' disabled aria-busy="true"' : "") + ">\u041F\u043E\u043A\u0430\u0437\u0430\u0442\u044C \u0435\u0449\u0451</button>" : "");
    }
  }
  async handleClick(event) {
    const target = event.target;
    const button = target?.closest?.("[data-rgd-action]");
    if (!button || !this.root?.contains?.(button)) return false;
    const action = button.dataset.rgdAction;
    if (action === "close") {
      this.window?.closeModal?.();
      this.dispose();
      return true;
    }
    if (action === "refresh") return this.load();
    if (action === "more") return this.load({ append: true });
    const id = button.dataset.groupId;
    if (!id) return false;
    if (action === "open") {
      this.window?.closeModal?.();
      this.dispose();
      await this.window?.openConversation?.(id);
      return true;
    }
    if (action === "join") {
      if (button.disabled) return false;
      button.disabled = true;
      button.setAttribute?.("aria-busy", "true");
      let result;
      try {
        result = await this.groupCommands?.joinPublic?.(id);
      } catch (error) {
        button.disabled = false;
        button.removeAttribute?.("aria-busy");
        throw error;
      }
      if (!result?.ok) {
        button.disabled = false;
        button.removeAttribute?.("aria-busy");
        this.notify(result?.error?.message || "\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u0432\u0441\u0442\u0443\u043F\u0438\u0442\u044C \u0432 \u0433\u0440\u0443\u043F\u043F\u0443.");
        return false;
      }
      this.joinedIds.add(String(id));
      this.notify("\u0412\u044B \u0432\u0441\u0442\u0443\u043F\u0438\u043B\u0438 \u0432 \u0433\u0440\u0443\u043F\u043F\u0443.");
      this.window?.closeModal?.();
      this.dispose();
      return true;
    }
    return false;
  }
  invalidate() {
    this.sequence += 1;
  }
  dispose() {
    this.invalidate();
    this.root?.removeEventListener?.("input", this.onInput);
    this.root?.removeEventListener?.("click", this.onClick);
    this.root = null;
    this.groups = [];
    this.joinedIds = /* @__PURE__ */ new Set();
    this.query = "";
    this.offset = 0;
    this.hasMore = false;
    this.loading = false;
    this.errorMessage = "";
  }
}
export {
  GroupDirectoryController,
  renderPublicGroupDirectory
};
