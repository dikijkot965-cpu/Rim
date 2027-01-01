import { escapeHtml as esc } from "../core/html.js";
import { bindOwnedGlobal } from "../core/global-lease.js";
function isRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function asRecord(value) {
  return isRecord(value) ? value : null;
}
function asRecords(value) {
  return Array.isArray(value) ? value.filter(isRecord) : [];
}
function formatDate(value) {
  if (!value) return "\u2014";
  const date = new Date(String(value));
  return Number.isNaN(date.getTime()) ? "\u2014" : date.toLocaleString("ru-RU");
}
class ImperialFeaturesController {
  client;
  getUser;
  isImperator;
  window;
  showModal;
  notify;
  handleCloseAction;
  handleBulletinAction;
  modalRoot = null;
  bulletinRoot = null;
  globalCleanups = [];
  constructor({
    client,
    getUser,
    isImperator = () => false,
    showModal = null,
    notify = null,
    windowRef = globalThis.window
  } = {}) {
    this.client = client;
    this.getUser = getUser;
    this.isImperator = isImperator;
    this.window = windowRef;
    this.showModal = showModal || ((html) => this.window?.showModal?.(html));
    this.notify = notify || ((message) => this.window?.toast?.(message));
    this.handleCloseAction = (event) => {
      const target = event.target;
      if (target?.closest?.("[data-rim-imperial-close]")) this.window?.closeModal?.();
    };
    this.handleBulletinAction = (event) => {
      const target = event.target;
      const button = target?.closest("[data-rim-bulletin]");
      if (!button) return;
      const action = button.dataset.rimBulletin;
      const id = button.dataset.id || "";
      if (action === "create") void this.createBulletin();
      else if (action === "approve") void this.moderateBulletin(id, "approved");
      else if (action === "reject") void this.moderateBulletin(id, "rejected");
      else if (action === "delete") void this.deleteBulletin(id);
    };
  }
  #show(html) {
    this.showModal(html);
    const root = this.window?.document?.getElementById?.("modalRoot") || null;
    if (this.modalRoot && this.modalRoot !== root) {
      this.modalRoot.removeEventListener("click", this.handleCloseAction);
    }
    this.modalRoot = root;
    root?.addEventListener?.("click", this.handleCloseAction);
  }
  #user() {
    const user = this.getUser?.();
    return user && typeof user.id === "string" && user.id.trim() ? user : null;
  }
  async openBulletinBoard() {
    const user = this.#user();
    if (!user?.id) return this.notify?.("\u041D\u0443\u0436\u0435\u043D \u0432\u0445\u043E\u0434 \u0432 \u0430\u043A\u043A\u0430\u0443\u043D\u0442.");
    if (!this.client) return this.notify?.("\u0421\u0435\u0440\u0432\u0438\u0441 \u0432\u0440\u0435\u043C\u0435\u043D\u043D\u043E \u043D\u0435\u0434\u043E\u0441\u0442\u0443\u043F\u0435\u043D.");
    const { data, error } = await this.client.from("bulletin_posts").select("*").order("created_at", { ascending: false }).limit(80);
    if (error) return this.notify?.("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u0437\u0430\u0433\u0440\u0443\u0437\u0438\u0442\u044C \u0434\u043E\u0441\u043A\u0443 \u043E\u0431\u044A\u044F\u0432\u043B\u0435\u043D\u0438\u0439: " + (error.message || "\u043E\u0448\u0438\u0431\u043A\u0430"));
    const rows = asRecords(data);
    const imperator = this.isImperator?.() === true;
    const html = rows.map((p) => {
      const status = String(p.status ?? "");
      const statusLabel = status === "approved" ? "\u041E\u043F\u0443\u0431\u043B\u0438\u043A\u043E\u0432\u0430\u043D\u043E" : status === "rejected" ? "\u041E\u0442\u043A\u043B\u043E\u043D\u0435\u043D\u043E" : "\u041D\u0430 \u043C\u043E\u0434\u0435\u0440\u0430\u0446\u0438\u0438";
      const canMod = imperator && status === "pending";
      const canDel = imperator || String(p.author_id) === String(user.id);
      return `<div class="card" style="margin-bottom:10px">
        <b>${esc(p.title)}</b>
        <div style="white-space:pre-wrap;margin:7px 0">${esc(p.body)}</div>
        <div class="feature-small">${formatDate(p.created_at)} \xB7 ${statusLabel}</div>
        <div class="feature-actions" style="display:flex;gap:6px;flex-wrap:wrap;margin-top:8px">
          ${canMod ? `<button class="primary-btn" type="button" data-rim-bulletin="approve" data-id="${esc(p.id)}">\u041E\u0434\u043E\u0431\u0440\u0438\u0442\u044C</button>
          <button class="action-btn danger-btn" type="button" data-rim-bulletin="reject" data-id="${esc(p.id)}">\u041E\u0442\u043A\u043B\u043E\u043D\u0438\u0442\u044C</button>` : ""}
          ${canDel ? `<button class="action-btn danger-btn" type="button" data-rim-bulletin="delete" data-id="${esc(p.id)}">\u0423\u0434\u0430\u043B\u0438\u0442\u044C</button>` : ""}
        </div>
      </div>`;
    }).join("");
    this.#show(`<h2 class="modal-title">\u{1F4DC} \u0418\u043C\u043F\u0435\u0440\u0441\u043A\u0430\u044F \u0434\u043E\u0441\u043A\u0430 \u043E\u0431\u044A\u044F\u0432\u043B\u0435\u043D\u0438\u0439</h2>
      <div class="feature-banner" style="margin-bottom:10px">\u0417\u0430\u043F\u0440\u0435\u0449\u0435\u043D\u044B \u043C\u043E\u0448\u0435\u043D\u043D\u0438\u0447\u0435\u0441\u043A\u0438\u0435 \u043E\u0431\u044A\u044F\u0432\u043B\u0435\u043D\u0438\u044F. \u0420\u0430\u0437\u0440\u0435\u0448\u0435\u043D\u044B \u043F\u0440\u0438\u0433\u043B\u0430\u0448\u0435\u043D\u0438\u044F \u0432 \u043A\u0430\u043D\u0430\u043B\u044B \u0438 \u043F\u043E\u0438\u0441\u043A \u043B\u044E\u0434\u0435\u0439 \u0441 \u043E\u0431\u0449\u0438\u043C\u0438 \u0438\u043D\u0442\u0435\u0440\u0435\u0441\u0430\u043C\u0438.</div>
      <button class="primary-btn" style="width:100%;margin-bottom:10px" type="button" data-rim-bulletin="create">\uFF0B \u0420\u0430\u0437\u043C\u0435\u0441\u0442\u0438\u0442\u044C \u043E\u0431\u044A\u044F\u0432\u043B\u0435\u043D\u0438\u0435</button>
      ${html || '<div class="empty-state">\u041E\u0431\u044A\u044F\u0432\u043B\u0435\u043D\u0438\u0439 \u043F\u043E\u043A\u0430 \u043D\u0435\u0442.</div>'}
      <button class="action-btn" style="width:100%;margin-top:10px" type="button" data-rim-imperial-close="1">\u0417\u0430\u043A\u0440\u044B\u0442\u044C</button>`);
    this.#bindBulletin();
  }
  #bindBulletin() {
    const root = this.window?.document?.getElementById?.("modalRoot") || null;
    if (!root || this.bulletinRoot === root) return;
    this.bulletinRoot?.removeEventListener("click", this.handleBulletinAction);
    if (this.bulletinRoot?.dataset.rimBulletinBound === "1") {
      delete this.bulletinRoot.dataset.rimBulletinBound;
    }
    this.bulletinRoot = null;
    if (root.dataset.rimBulletinBound) return;
    this.bulletinRoot = root;
    root.dataset.rimBulletinBound = "1";
    root.addEventListener("click", this.handleBulletinAction);
  }
  async createBulletin() {
    const user = this.#user();
    if (!user?.id) return;
    if (!this.client) return this.notify?.("\u0421\u0435\u0440\u0432\u0438\u0441 \u0432\u0440\u0435\u043C\u0435\u043D\u043D\u043E \u043D\u0435\u0434\u043E\u0441\u0442\u0443\u043F\u0435\u043D.");
    const title = this.window?.prompt?.("\u0417\u0430\u0433\u043E\u043B\u043E\u0432\u043E\u043A \u043E\u0431\u044A\u044F\u0432\u043B\u0435\u043D\u0438\u044F:");
    if (!title?.trim()) return;
    const body = this.window?.prompt?.("\u0422\u0435\u043A\u0441\u0442 \u043E\u0431\u044A\u044F\u0432\u043B\u0435\u043D\u0438\u044F:");
    if (!body?.trim()) return;
    const { error } = await this.client.from("bulletin_posts").insert({
      author_id: user.id,
      title: title.trim(),
      body: body.trim(),
      status: "pending"
    });
    if (error) return this.notify?.("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u043E\u0442\u043F\u0440\u0430\u0432\u0438\u0442\u044C \u043E\u0431\u044A\u044F\u0432\u043B\u0435\u043D\u0438\u0435: " + (error.message || "\u043E\u0448\u0438\u0431\u043A\u0430"));
    this.notify?.("\u041E\u0431\u044A\u044F\u0432\u043B\u0435\u043D\u0438\u0435 \u043E\u0442\u043F\u0440\u0430\u0432\u043B\u0435\u043D\u043E \u043D\u0430 \u043C\u043E\u0434\u0435\u0440\u0430\u0446\u0438\u044E.");
    return this.openBulletinBoard();
  }
  async moderateBulletin(id, status) {
    if (!this.isImperator?.()) return this.notify?.("\u041D\u0435\u0434\u043E\u0441\u0442\u0430\u0442\u043E\u0447\u043D\u043E \u043F\u0440\u0430\u0432.");
    if (!id.trim() || status !== "approved" && status !== "rejected") {
      return this.notify?.("\u041D\u0435\u043A\u043E\u0440\u0440\u0435\u043A\u0442\u043D\u044B\u0435 \u043F\u0430\u0440\u0430\u043C\u0435\u0442\u0440\u044B \u043C\u043E\u0434\u0435\u0440\u0430\u0446\u0438\u0438.");
    }
    if (!this.client) return this.notify?.("\u0421\u0435\u0440\u0432\u0438\u0441 \u0432\u0440\u0435\u043C\u0435\u043D\u043D\u043E \u043D\u0435\u0434\u043E\u0441\u0442\u0443\u043F\u0435\u043D.");
    const { error } = await this.client.from("bulletin_posts").update({ status, updated_at: (/* @__PURE__ */ new Date()).toISOString() }).eq("id", id);
    if (error) return this.notify?.("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u0438\u0437\u043C\u0435\u043D\u0438\u0442\u044C \u0441\u0442\u0430\u0442\u0443\u0441: " + (error.message || "\u043E\u0448\u0438\u0431\u043A\u0430"));
    return this.openBulletinBoard();
  }
  async deleteBulletin(id) {
    if (!id.trim() || !this.window?.confirm?.("\u0423\u0434\u0430\u043B\u0438\u0442\u044C \u043E\u0431\u044A\u044F\u0432\u043B\u0435\u043D\u0438\u0435?")) return;
    if (!this.client) return this.notify?.("\u0421\u0435\u0440\u0432\u0438\u0441 \u0432\u0440\u0435\u043C\u0435\u043D\u043D\u043E \u043D\u0435\u0434\u043E\u0441\u0442\u0443\u043F\u0435\u043D.");
    const { error } = await this.client.from("bulletin_posts").delete().eq("id", id);
    if (error) return this.notify?.("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u0443\u0434\u0430\u043B\u0438\u0442\u044C: " + (error.message || "\u043E\u0448\u0438\u0431\u043A\u0430"));
    return this.openBulletinBoard();
  }
  async openNotifications() {
    const user = this.#user();
    if (!user?.id) return this.notify?.("\u041D\u0443\u0436\u0435\u043D \u0432\u0445\u043E\u0434 \u0432 \u0430\u043A\u043A\u0430\u0443\u043D\u0442.");
    if (!this.client) return this.notify?.("\u0421\u0435\u0440\u0432\u0438\u0441 \u0432\u0440\u0435\u043C\u0435\u043D\u043D\u043E \u043D\u0435\u0434\u043E\u0441\u0442\u0443\u043F\u0435\u043D.");
    const { data, error } = await this.client.from("app_notifications").select("*").eq("user_id", user.id).order("created_at", { ascending: false }).limit(60);
    if (error) return this.notify?.("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u0437\u0430\u0433\u0440\u0443\u0437\u0438\u0442\u044C \u0443\u0432\u0435\u0434\u043E\u043C\u043B\u0435\u043D\u0438\u044F: " + (error.message || "\u043E\u0448\u0438\u0431\u043A\u0430"));
    const rows = asRecords(data);
    const html = rows.map((n) => `<div class="feature-comment" style="opacity:${n.is_read ? ".65" : "1"};margin-bottom:8px">
      <b>${esc(n.title)}</b>
      <div style="font-size:13px;margin:4px 0">${esc(n.body || "")}</div>
      <div class="feature-small">${formatDate(n.created_at)}</div>
    </div>`).join("");
    this.#show(`<h2 class="modal-title">\u{1F514} \u0423\u0432\u0435\u0434\u043E\u043C\u043B\u0435\u043D\u0438\u044F</h2>
      ${html || '<div class="empty-state">\u041F\u043E\u043A\u0430 \u043D\u0435\u0442 \u0443\u0432\u0435\u0434\u043E\u043C\u043B\u0435\u043D\u0438\u0439.</div>'}
      <button class="primary-btn" style="width:100%;margin-top:12px" type="button" data-rim-imperial-close="1">\u0417\u0430\u043A\u0440\u044B\u0442\u044C</button>`);
  }
  async openAchievements() {
    const user = this.#user();
    if (!user?.id) return this.notify?.("\u041D\u0443\u0436\u0435\u043D \u0432\u0445\u043E\u0434 \u0432 \u0430\u043A\u043A\u0430\u0443\u043D\u0442.");
    if (!this.client) return this.notify?.("\u0421\u0435\u0440\u0432\u0438\u0441 \u0432\u0440\u0435\u043C\u0435\u043D\u043D\u043E \u043D\u0435\u0434\u043E\u0441\u0442\u0443\u043F\u0435\u043D.");
    const { data, error } = await this.client.from("user_achievements").select("awarded_at,achievements(id,code,title,description,icon)").eq("user_id", user.id).order("awarded_at", { ascending: false });
    if (error) return this.notify?.("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u0437\u0430\u0433\u0440\u0443\u0437\u0438\u0442\u044C \u0434\u043E\u0441\u0442\u0438\u0436\u0435\u043D\u0438\u044F: " + (error.message || "\u043E\u0448\u0438\u0431\u043A\u0430"));
    const rows = asRecords(data);
    const html = rows.map((x) => {
      const achievement = asRecord(x.achievements) || {};
      return `<div class="achievement" style="display:flex;gap:10px;margin-bottom:10px">
        <div class="achievement-icon">${esc(achievement.icon || "\u{1F3C5}")}</div>
        <div><b>${esc(achievement.title || achievement.code || "\u0414\u043E\u0441\u0442\u0438\u0436\u0435\u043D\u0438\u0435")}</b>
        <div class="feature-small">${esc(achievement.description || "")} \xB7 ${formatDate(x.awarded_at)}</div></div>
      </div>`;
    }).join("");
    this.#show(`<h2 class="modal-title">\u{1F3C5} \u0414\u043E\u0441\u0442\u0438\u0436\u0435\u043D\u0438\u044F</h2>
      ${html || '<div class="empty-state">\u041F\u043E\u043A\u0430 \u043D\u0435\u0442 \u043F\u043E\u043B\u0443\u0447\u0435\u043D\u043D\u044B\u0445 \u0434\u043E\u0441\u0442\u0438\u0436\u0435\u043D\u0438\u0439.</div>'}
      <button class="primary-btn" style="width:100%;margin-top:12px" type="button" data-rim-imperial-close="1">\u0417\u0430\u043A\u0440\u044B\u0442\u044C</button>`);
  }
  async openMemberCard() {
    const user = this.#user();
    if (!user?.id) return this.notify?.("\u041D\u0443\u0436\u0435\u043D \u0432\u0445\u043E\u0434 \u0432 \u0430\u043A\u043A\u0430\u0443\u043D\u0442.");
    if (!this.client) return this.notify?.("\u0421\u0435\u0440\u0432\u0438\u0441 \u0432\u0440\u0435\u043C\u0435\u043D\u043D\u043E \u043D\u0435\u0434\u043E\u0441\u0442\u0443\u043F\u0435\u043D.");
    const { data, error } = await this.client.from("profiles").select("username,display_name,member_number,created_at,name_color").eq("id", user.id).maybeSingle();
    if (error) return this.notify?.("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u043E\u0442\u043A\u0440\u044B\u0442\u044C \u0443\u0434\u043E\u0441\u0442\u043E\u0432\u0435\u0440\u0435\u043D\u0438\u0435: " + (error.message || "\u043E\u0448\u0438\u0431\u043A\u0430"));
    const profile = asRecord(data) || {};
    const createdValue = profile.created_at;
    const createdDate = createdValue ? new Date(String(createdValue)) : null;
    const created = createdDate && !Number.isNaN(createdDate.getTime()) ? createdDate.toLocaleDateString("ru-RU") : "\u2014";
    this.#show(`<h2 class="modal-title">\u{1FAAA} \u0418\u043C\u043F\u0435\u0440\u0441\u043A\u043E\u0435 \u0443\u0434\u043E\u0441\u0442\u043E\u0432\u0435\u0440\u0435\u043D\u0438\u0435</h2>
      <div class="member-id" style="text-align:center;padding:12px">
        <div style="font-size:28px">\u269C</div>
        <div class="serial">RIM \xB7 MEMBER</div>
        <h2 style="color:var(--gold2);margin:12px 0 5px">${esc(profile.display_name || profile.username || "\u0423\u0447\u0430\u0441\u0442\u043D\u0438\u043A")}</h2>
        <div>@${esc(profile.username || "")}</div>
        <hr style="border-color:var(--border);margin:14px 0">
        <div class="serial">\u041D\u041E\u041C\u0415\u0420 \u0423\u0427\u0410\u0421\u0422\u041D\u0418\u041A\u0410</div>
        <div style="font-size:23px;font-weight:bold;margin:5px 0">${esc(profile.member_number ?? "\u041D\u0435 \u043F\u0440\u0438\u0441\u0432\u043E\u0435\u043D")}</div>
        <div class="feature-small">\u0412 \u0441\u0438\u0441\u0442\u0435\u043C\u0435 \u0441 ${created}</div>
      </div>
      <button class="primary-btn" style="width:100%;margin-top:12px" type="button" data-rim-imperial-close="1">\u0417\u0430\u043A\u0440\u044B\u0442\u044C</button>`);
  }
  openNotificationSettings() {
    this.#show(`<h2 class="modal-title">\u2699 \u041E\u043F\u043E\u0432\u0435\u0449\u0435\u043D\u0438\u044F</h2>
      <p class="muted">\u041D\u0430\u0441\u0442\u0440\u043E\u0439\u043A\u0438 push \u0438 \u0442\u0438\u043F\u043E\u0432 \u043E\u043F\u043E\u0432\u0435\u0449\u0435\u043D\u0438\u0439 \u043F\u043E\u044F\u0432\u044F\u0442\u0441\u044F \u0437\u0434\u0435\u0441\u044C. \u041F\u043E\u043A\u0430 \u0438\u0441\u043F\u043E\u043B\u044C\u0437\u0443\u0439\u0442\u0435 \u0441\u0438\u0441\u0442\u0435\u043C\u043D\u044B\u0435 \u0440\u0430\u0437\u0440\u0435\u0448\u0435\u043D\u0438\u044F \u0431\u0440\u0430\u0443\u0437\u0435\u0440\u0430.</p>
      <button class="primary-btn" style="width:100%;margin-top:12px" type="button" data-rim-imperial-close="1">\u0417\u0430\u043A\u0440\u044B\u0442\u044C</button>`);
  }
  bindGlobals() {
    const win = this.window;
    if (!win) return false;
    if (this.globalCleanups.length > 0) return true;
    const target = win;
    this.globalCleanups.push(bindOwnedGlobal(target, "openBulletinBoard", () => this.openBulletinBoard()));
    this.globalCleanups.push(bindOwnedGlobal(target, "openNotifications", () => this.openNotifications()));
    this.globalCleanups.push(bindOwnedGlobal(target, "openAchievements", () => this.openAchievements()));
    this.globalCleanups.push(bindOwnedGlobal(target, "openMemberCard", () => this.openMemberCard()));
    this.globalCleanups.push(bindOwnedGlobal(target, "openNotificationSettings", () => this.openNotificationSettings()));
    this.globalCleanups.push(bindOwnedGlobal(target, "rimOpenBlocks", () => {
      this.#show(`<h2 class="modal-title">\u{1F6AB} \u0427\u0451\u0440\u043D\u044B\u0439 \u0441\u043F\u0438\u0441\u043E\u043A</h2>
        <p class="muted">\u0423\u043F\u0440\u0430\u0432\u043B\u0435\u043D\u0438\u0435 \u0431\u043B\u043E\u043A\u0438\u0440\u043E\u0432\u043A\u0430\u043C\u0438 \u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u0435\u0439.</p>
        <button class="primary-btn" style="width:100%;margin-top:12px" type="button" data-rim-imperial-close="1">\u0417\u0430\u043A\u0440\u044B\u0442\u044C</button>`);
    }));
    return true;
  }
  dispose() {
    for (const cleanup of this.globalCleanups.reverse()) cleanup();
    this.globalCleanups.length = 0;
    this.modalRoot?.removeEventListener("click", this.handleCloseAction);
    this.modalRoot = null;
    this.bulletinRoot?.removeEventListener("click", this.handleBulletinAction);
    if (this.bulletinRoot?.dataset.rimBulletinBound === "1") {
      delete this.bulletinRoot.dataset.rimBulletinBound;
    }
    this.bulletinRoot = null;
  }
}
export {
  ImperialFeaturesController
};
