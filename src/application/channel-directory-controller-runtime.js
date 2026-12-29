import { escapeHtml } from "../core/html.js";
import { sanitizeChannelMediaUrl } from "./channel-feed-input-policy.js";
const CHANNEL_SCOPE_ALL = "all";
const CHANNEL_SCOPE_SUBSCRIBED = "subscribed";
function safeCreatedDate(value) {
  if (!value) return "";
  try {
    const date = new Date(value);
    if (!Number.isFinite(date.getTime())) return "";
    return date.toLocaleDateString("ru-RU", { day: "numeric", month: "short", year: "numeric" });
  } catch {
    return "";
  }
}
function normalizeIds(values) {
  const source = values instanceof Set ? [...values] : Array.isArray(values) ? values : [];
  return new Set(source.filter((value) => value !== null && value !== void 0).map(String));
}
function isChannelRecord(value) {
  if (!value || typeof value !== "object") return false;
  const record = value;
  return (typeof record.id === "string" || typeof record.id === "number") && String(record.id).trim().length > 0;
}
function errorMessage(error, fallback) {
  if (error && typeof error === "object" && "message" in error) {
    const message = error.message;
    if (message) return String(message);
  }
  return fallback;
}
function normalizeChannelScope(value) {
  return value === CHANNEL_SCOPE_SUBSCRIBED ? CHANNEL_SCOPE_SUBSCRIBED : CHANNEL_SCOPE_ALL;
}
function renderChannelDirectoryRows(channels, subscribedIds, scope = CHANNEL_SCOPE_ALL, query = "", category = "all") {
  const subscribed = normalizeIds(subscribedIds);
  const term = String(query || "").trim().toLocaleLowerCase("ru");
  const selectedCategory = String(category || "all");
  const source = Array.isArray(channels) ? channels.filter(isChannelRecord) : [];
  const rows = source.filter((channel) => {
    return (normalizeChannelScope(scope) !== CHANNEL_SCOPE_SUBSCRIBED || subscribed.has(String(channel.id))) && (selectedCategory === "all" || String(channel.catalog_category || "") === selectedCategory) && (!term || `${channel.title || ""} ${channel.username || ""} ${channel.description || ""} ${channel.catalog_category || ""}`.toLocaleLowerCase("ru").includes(term));
  });
  if (!rows.length) {
    const message = term ? "\u041F\u043E \u0437\u0430\u043F\u0440\u043E\u0441\u0443 \u043D\u0438\u0447\u0435\u0433\u043E \u043D\u0435 \u043D\u0430\u0439\u0434\u0435\u043D\u043E." : normalizeChannelScope(scope) === CHANNEL_SCOPE_SUBSCRIBED ? "\u0412\u044B \u0435\u0449\u0451 \u043D\u0435 \u043F\u043E\u0434\u043F\u0438\u0441\u0430\u043D\u044B \u043D\u0430 \u043A\u0430\u043D\u0430\u043B\u044B." : "\u041A\u0430\u043D\u0430\u043B\u043E\u0432 \u043F\u043E\u043A\u0430 \u043D\u0435\u0442.";
    return `<div class="empty-state rim-channel-empty">${message}</div>`;
  }
  return rows.map((channel) => {
    const id = escapeHtml(channel.id);
    const isSubscribed = subscribed.has(String(channel.id));
    const isPublic = channel.is_public === true;
    const canOpen = isSubscribed || isPublic;
    const visibility = isPublic ? "\u041F\u0443\u0431\u043B\u0438\u0447\u043D\u044B\u0439 \u043A\u0430\u043D\u0430\u043B" : "\u0417\u0430\u043A\u0440\u044B\u0442\u044B\u0439 \u043A\u0430\u043D\u0430\u043B";
    const username = channel.username ? `@${escapeHtml(channel.username)}` : "";
    const channelCategory = channel.catalog_category ? `<span class="rim-channel-category">${escapeHtml(channel.catalog_category)}</span>` : "";
    const action = isSubscribed ? `<button class="action-btn rim-channel-open" type="button" data-rim-channel-action="open" data-channel-id="${id}">\u041E\u0442\u043A\u0440\u044B\u0442\u044C</button>` : isPublic ? `<button class="primary-btn" type="button" data-rim-channel-action="join" data-channel-id="${id}">\u041F\u043E\u0434\u043F\u0438\u0441\u0430\u0442\u044C\u0441\u044F</button>` : '<small class="rim-channel-invite">\u041F\u043E \u043F\u0440\u0438\u0433\u043B\u0430\u0448\u0435\u043D\u0438\u044E</small>';
    let avatarUrl = "";
    try {
      avatarUrl = sanitizeChannelMediaUrl(channel.avatar_url);
    } catch {
      avatarUrl = "";
    }
    const avatar = avatarUrl ? `<img src="${escapeHtml(avatarUrl)}" alt="" loading="lazy">` : `<span>${escapeHtml(String(channel.title || "\u041A\u0430\u043D\u0430\u043B").trim().slice(0, 1).toLocaleUpperCase("ru") || "\u041A")}</span>`;
    const created = safeCreatedDate(channel.created_at);
    const rowAction = canOpen ? `data-rim-channel-action="open" data-channel-id="${id}" tabindex="0"` : `data-channel-id="${id}" aria-disabled="true"`;
    return `<article class="rim-channel-row rim-channel-card" ${rowAction}><div class="rim-channel-avatar">${avatar}</div><div class="rim-channel-copy"><div class="rim-channel-title-line"><div class="rim-channel-name">${escapeHtml(channel.title || "\u041A\u0430\u043D\u0430\u043B")}</div>${isSubscribed ? '<span class="rim-channel-subscribed">\u2713 \u041F\u043E\u0434\u043F\u0438\u0441\u043A\u0430</span>' : ""}</div><div class="rim-channel-handle">${username || visibility}</div><div class="rim-channel-description">${escapeHtml(channel.description || "\u041E\u043F\u0438\u0441\u0430\u043D\u0438\u0435 \u043A\u0430\u043D\u0430\u043B\u0430 \u043F\u043E\u043A\u0430 \u043D\u0435 \u0434\u043E\u0431\u0430\u0432\u043B\u0435\u043D\u043E.")}</div><div class="rim-channel-meta"><span>${visibility}</span>${channelCategory}${created ? `<span>\u0421\u043E\u0437\u0434\u0430\u043D ${escapeHtml(created)}</span>` : ""}</div></div><div class="rim-channel-row-actions">${action}</div></article>`;
  }).join("");
}
class ChannelDirectoryController {
  constructor({
    repository,
    getUser,
    documentRef = globalThis.document,
    windowRef = globalThis.window,
    logger = null
  } = {}) {
    this.repository = repository;
    this.getUser = getUser;
    this.document = documentRef || void 0;
    this.window = windowRef || void 0;
    this.logger = logger;
    this.scope = CHANNEL_SCOPE_ALL;
    this.query = "";
    this.category = "all";
    this.channels = [];
    this.subscribedIds = /* @__PURE__ */ new Set();
    this.requestSequence = 0;
    this.boundList = null;
    this.boundSearch = null;
    this.boundFilters = null;
    this.boundScopeSelect = null;
    this.searchInputHandler = (event) => {
      const target = event.target;
      this.query = String(target?.value ?? this.boundSearch?.value ?? "");
      this.render();
    };
    this.categoryClickHandler = (event) => {
      const target = event.target;
      const button = target?.closest("[data-rim-channel-category]");
      if (!button || !this.boundFilters?.contains(button)) return;
      this.category = button.dataset.rimChannelCategory || "all";
      this.render();
    };
    this.scopeChangeHandler = (event) => {
      const target = event.target;
      void this.setScope(target?.value);
    };
    this.listKeyHandler = (event) => {
      if (event.key !== "Enter" && event.key !== " ") return;
      const target = event.target;
      const row = target?.closest('.rim-channel-card[data-rim-channel-action="open"][data-channel-id]');
      if (!row || !this.boundList?.contains(row) || target?.closest("button")) return;
      event.preventDefault();
      const id = row.dataset.channelId;
      if (id) this.window?.openChannel?.(id);
    };
    this.listClickHandler = (event) => {
      const target = event.target;
      const button = target?.closest("[data-rim-channel-action]");
      if (!button || !this.boundList?.contains(button)) return;
      const id = button.dataset.channelId;
      if (!id) return;
      if (button.dataset.rimChannelAction === "open") this.window?.openChannel?.(id);
      else if (button.dataset.rimChannelAction === "join") this.window?.rimJoinChannel?.(id);
    };
  }
  getList() {
    return this.document?.getElementById("channelList") || null;
  }
  #bindFilterControls(search, filters, select) {
    if (this.boundSearch !== search) {
      this.boundSearch?.removeEventListener("input", this.searchInputHandler);
      this.boundSearch = search;
      this.boundSearch.addEventListener("input", this.searchInputHandler);
    }
    if (this.boundFilters !== filters) {
      this.boundFilters?.removeEventListener("click", this.categoryClickHandler);
      this.boundFilters = filters;
      this.boundFilters.addEventListener("click", this.categoryClickHandler);
    }
    if (this.boundScopeSelect !== select) {
      this.boundScopeSelect?.removeEventListener("change", this.scopeChangeHandler);
      this.boundScopeSelect = select;
      this.boundScopeSelect.addEventListener("change", this.scopeChangeHandler);
    }
  }
  #unbindFilterControls() {
    this.boundSearch?.removeEventListener("input", this.searchInputHandler);
    this.boundFilters?.removeEventListener("click", this.categoryClickHandler);
    this.boundScopeSelect?.removeEventListener("change", this.scopeChangeHandler);
    this.boundSearch = null;
    this.boundFilters = null;
    this.boundScopeSelect = null;
  }
  ensureFilterControl() {
    const doc = this.document;
    const section = doc?.getElementById("channelsSection");
    const list = this.getList();
    if (!doc || !section || !list) return null;
    let search = doc.getElementById("rimChannelSearch");
    if (!search) {
      search = doc.createElement("input");
      search.id = "rimChannelSearch";
      search.className = "field rim-channel-search";
      search.type = "search";
      search.placeholder = "\u041D\u0430\u0439\u0442\u0438 \u043A\u0430\u043D\u0430\u043B \u043F\u043E \u043D\u0430\u0437\u0432\u0430\u043D\u0438\u044E \u0438\u043B\u0438 \u043E\u043F\u0438\u0441\u0430\u043D\u0438\u044E";
      section.insertBefore(search, list);
    }
    let filters = doc.getElementById("rimChannelCategoryFilters");
    if (!filters) {
      filters = doc.createElement("div");
      filters.id = "rimChannelCategoryFilters";
      filters.className = "rim-channel-category-filters";
      filters.setAttribute?.("aria-label", "\u041A\u0430\u0442\u0435\u0433\u043E\u0440\u0438\u0438 \u043A\u0430\u043D\u0430\u043B\u043E\u0432");
      section.insertBefore(filters, list);
    }
    let select = doc.getElementById("rimChannelScope");
    if (!select) {
      select = doc.createElement("select");
      select.id = "rimChannelScope";
      select.className = "field rim-channel-subscribe-select";
      select.innerHTML = '<option value="all">\u0412\u0441\u0435 \u0434\u043E\u0441\u0442\u0443\u043F\u043D\u044B\u0435 \u043A\u0430\u043D\u0430\u043B\u044B</option><option value="subscribed">\u0422\u043E\u043B\u044C\u043A\u043E \u043C\u043E\u0438 \u043F\u043E\u0434\u043F\u0438\u0441\u043A\u0438</option>';
      section.insertBefore(select, list);
    }
    this.#bindFilterControls(search, filters, select);
    select.value = this.scope;
    return select;
  }
  render() {
    const filters = this.document?.getElementById("rimChannelCategoryFilters");
    if (filters) {
      const categories = [...new Set(this.channels.map((channel) => String(channel.catalog_category || "").trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, "ru"));
      const values = ["all", ...categories];
      if (this.category !== "all" && !categories.includes(this.category)) this.category = "all";
      filters.innerHTML = values.map((value) => {
        const label = value === "all" ? "\u0412\u0441\u0435 \u043A\u0430\u0442\u0435\u0433\u043E\u0440\u0438\u0438" : escapeHtml(value);
        const selected = value === this.category ? " active" : "";
        return `<button type="button" class="rim-channel-category-filter${selected}" data-rim-channel-category="${value === "all" ? "all" : escapeHtml(value)}" aria-pressed="${value === this.category}">${label}</button>`;
      }).join("");
    }
    const list = this.getList();
    if (list) list.innerHTML = renderChannelDirectoryRows(this.channels, this.subscribedIds, this.scope, this.query, this.category);
  }
  bindList(list) {
    if (this.boundList === list) return;
    this.boundList?.removeEventListener("click", this.listClickHandler);
    this.boundList?.removeEventListener("keydown", this.listKeyHandler);
    this.boundList = list;
    this.boundList?.addEventListener("click", this.listClickHandler);
    this.boundList?.addEventListener("keydown", this.listKeyHandler);
  }
  async setScope(scope) {
    this.scope = normalizeChannelScope(scope);
    const select = this.document?.getElementById("rimChannelScope");
    if (select) select.value = this.scope;
    return this.load();
  }
  async load() {
    const list = this.getList();
    if (!list) return [];
    this.ensureFilterControl();
    this.bindList(list);
    const sequence = ++this.requestSequence;
    let user;
    try {
      user = this.getUser?.();
    } catch (error) {
      if (sequence === this.requestSequence) list.innerHTML = `<div class="notice">${escapeHtml(errorMessage(error, "\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u043E\u043F\u0440\u0435\u0434\u0435\u043B\u0438\u0442\u044C \u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u044F."))}</div>`;
      return [];
    }
    if (user?.id === null || user?.id === void 0 || !String(user.id).trim()) {
      list.innerHTML = '<div class="notice">\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u043E\u043F\u0440\u0435\u0434\u0435\u043B\u0438\u0442\u044C \u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u044F.</div>';
      return [];
    }
    list.innerHTML = '<div class="feature-small">\u0417\u0430\u0433\u0440\u0443\u0437\u043A\u0430 \u043A\u0430\u043D\u0430\u043B\u043E\u0432\u2026</div>';
    try {
      const result = await this.repository?.getDirectory?.(user.id);
      if (sequence !== this.requestSequence) return [];
      if (!result) throw new Error("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u0437\u0430\u0433\u0440\u0443\u0437\u0438\u0442\u044C \u043A\u0430\u0442\u0430\u043B\u043E\u0433 \u043A\u0430\u043D\u0430\u043B\u043E\u0432.");
      if (!result.ok) throw result.error;
      this.channels = Array.isArray(result.value.channels) ? result.value.channels.filter(isChannelRecord) : [];
      this.subscribedIds = normalizeIds(result.value.subscribedChannelIds);
      this.render();
      return this.channels;
    } catch (error) {
      if (sequence !== this.requestSequence) return [];
      try {
        this.logger?.warn?.("channels.directory.load.failed", { message: errorMessage(error, "\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u0437\u0430\u0433\u0440\u0443\u0437\u0438\u0442\u044C \u043A\u0430\u043D\u0430\u043B\u044B.") });
      } catch {
      }
      list.innerHTML = `<div class="notice">${escapeHtml(errorMessage(error, "\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u0437\u0430\u0433\u0440\u0443\u0437\u0438\u0442\u044C \u043A\u0430\u043D\u0430\u043B\u044B."))}</div>`;
      return [];
    }
  }
  invalidate() {
    this.requestSequence++;
  }
  dispose() {
    this.invalidate();
    this.boundList?.removeEventListener("click", this.listClickHandler);
    this.boundList?.removeEventListener("keydown", this.listKeyHandler);
    this.boundList = null;
    this.#unbindFilterControls();
  }
}
export {
  ChannelDirectoryController,
  normalizeChannelScope,
  renderChannelDirectoryRows
};
