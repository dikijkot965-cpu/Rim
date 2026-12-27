import { Err, Ok } from "../core/result.js";
import { prepareAvatarImage } from "./avatar-image-processor.js";
function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (ch) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[ch]);
}
function initials(name) {
  const text = String(name || "?").trim();
  return (text.slice(0, 1) || "?").toUpperCase();
}
class ProfileController {
  client;
  getUser;
  getProfile;
  setProfile;
  isImperator;
  notify;
  showModal;
  closeModal;
  document;
  window;
  logger;
  privateDetails;
  inFlight;
  ensureInFlight;
  boundModal;
  previewUrl;
  disposed;
  profileLoadSequence;
  publicProfileSequence;
  handleModalAction;
  constructor({
    client,
    getUser,
    getProfile,
    setProfile = null,
    isImperator = () => false,
    notify = () => {
    },
    showModal = null,
    closeModal = null,
    documentRef = globalThis.document,
    windowRef = globalThis.window,
    logger = null
  } = {}) {
    this.client = client;
    this.getUser = getUser;
    this.getProfile = getProfile;
    this.setProfile = setProfile;
    this.isImperator = isImperator;
    this.notify = notify;
    this.showModal = showModal || ((html) => this.window?.showModal?.(html));
    this.closeModal = closeModal || (() => this.window?.closeModal?.());
    this.document = documentRef;
    this.window = windowRef;
    this.logger = logger;
    this.privateDetails = null;
    this.inFlight = /* @__PURE__ */ new Set();
    this.ensureInFlight = /* @__PURE__ */ new Map();
    this.boundModal = null;
    this.previewUrl = null;
    this.disposed = false;
    this.profileLoadSequence = 0;
    this.publicProfileSequence = 0;
    this.handleModalAction = (event) => {
      const button = event.target?.closest?.("[data-rim-profile-action]");
      if (!button) return;
      const action = button.dataset?.rimProfileAction;
      if (action === "close") {
        this.closeModal?.();
      } else if (action === "message") {
        this.closeModal?.();
        this.window?.startChatWith?.(button.dataset?.userId || "");
      } else if (action === "secret-chat") {
        this.closeModal?.();
        this.window?.startSecretChatWith?.(button.dataset?.userId || "");
      } else if (action === "add-to-group") {
        this.closeModal?.();
        this.window?.rimOpenAddUserToGroup?.(button.dataset?.userId || "", button.dataset?.username || "");
      } else if (action === "copy-username") {
        const username = String(button.dataset?.username || "").trim();
        if (!username) return;
        const value = "@" + username;
        const clipboard = this.window?.navigator?.clipboard;
        if (typeof clipboard?.writeText === "function") {
          void clipboard.writeText(value).then(
            () => this.notify("Username \u0441\u043A\u043E\u043F\u0438\u0440\u043E\u0432\u0430\u043D."),
            () => this.notify("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u0441\u043A\u043E\u043F\u0438\u0440\u043E\u0432\u0430\u0442\u044C username.")
          );
        } else {
          this.notify(value);
        }
      } else if (action === "copy-profile-id") {
        const profileId = String(button.dataset?.profileId || "").trim();
        if (!profileId) return;
        const clipboard = this.window?.navigator?.clipboard;
        if (typeof clipboard?.writeText === "function") {
          void clipboard.writeText(profileId).then(
            () => this.notify("ID \u043F\u0440\u043E\u0444\u0438\u043B\u044F \u0441\u043A\u043E\u043F\u0438\u0440\u043E\u0432\u0430\u043D."),
            () => this.notify("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u0441\u043A\u043E\u043F\u0438\u0440\u043E\u0432\u0430\u0442\u044C ID \u043F\u0440\u043E\u0444\u0438\u043B\u044F.")
          );
        } else {
          this.notify(profileId);
        }
      } else if (action === "save") {
        void this.saveFromDom().then((result) => {
          if (!result?.ok) this.notify(result?.error?.message || "\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u0441\u043E\u0445\u0440\u0430\u043D\u0438\u0442\u044C \u043F\u0440\u043E\u0444\u0438\u043B\u044C.");
        });
      } else if (action === "member-card") this.window?.openMemberCard?.();
      else if (action === "sign-out") this.window?.signOut?.();
    };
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
  async ensureProfile() {
    if (this.disposed) return Err(new Error("\u041F\u0440\u043E\u0444\u0438\u043B\u044C\u043D\u044B\u0439 \u043A\u043E\u043D\u0442\u0440\u043E\u043B\u043B\u0435\u0440 \u043E\u0441\u0442\u0430\u043D\u043E\u0432\u043B\u0435\u043D."));
    const user = this.getUser?.();
    if (!user?.id) return Err(new Error("\u0422\u0440\u0435\u0431\u0443\u0435\u0442\u0441\u044F \u0432\u0445\u043E\u0434 \u0432 \u0420\u0418\u041C."));
    const userId = String(user.id);
    const pending = this.ensureInFlight.get(userId);
    if (pending) return pending;
    const operation = this.ensureProfileForUser(user, userId);
    this.ensureInFlight.set(userId, operation);
    try {
      return await operation;
    } finally {
      if (this.ensureInFlight.get(userId) === operation) this.ensureInFlight.delete(userId);
    }
  }
  async ensureProfileForUser(user, userId) {
    const result = await this.loadProfile();
    if (!result.ok) return result;
    if (this.disposed || String(this.getUser?.()?.id || "") !== userId) return Err(new Error("\u0421\u0435\u0430\u043D\u0441 \u0438\u0437\u043C\u0435\u043D\u0438\u043B\u0441\u044F \u0432\u043E \u0432\u0440\u0435\u043C\u044F \u0437\u0430\u0433\u0440\u0443\u0437\u043A\u0438 \u043F\u0440\u043E\u0444\u0438\u043B\u044F."));
    if (result.value && (result.value.id || result.value.username)) return result;
    const username = `user_${String(user.id).slice(0, 8)}`;
    const { data, error } = await this.client.from("profiles").insert({ id: user.id, username, display_name: username }).select().single();
    if (error) return Err(error);
    if (this.disposed || String(this.getUser?.()?.id || "") !== userId) return Err(new Error("\u0421\u0435\u0430\u043D\u0441 \u0438\u0437\u043C\u0435\u043D\u0438\u043B\u0441\u044F \u0432\u043E \u0432\u0440\u0435\u043C\u044F \u0441\u043E\u0437\u0434\u0430\u043D\u0438\u044F \u043F\u0440\u043E\u0444\u0438\u043B\u044F."));
    if (data?.id != null && String(data.id) !== userId) return Err(new Error("\u0421\u043E\u0437\u0434\u0430\u043D\u043D\u044B\u0439 \u043F\u0440\u043E\u0444\u0438\u043B\u044C \u043F\u0440\u0438\u043D\u0430\u0434\u043B\u0435\u0436\u0438\u0442 \u0434\u0440\u0443\u0433\u043E\u043C\u0443 \u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u044E."));
    try {
      this.setProfile?.(data);
    } catch {
    }
    return Ok(data);
  }
  isCurrentProfileRequest(userId, sequence) {
    return !this.disposed && this.profileLoadSequence === sequence && String(this.getUser?.()?.id || "") === userId;
  }
  async loadProfile() {
    if (this.disposed) return Err(new Error("\u041F\u0440\u043E\u0444\u0438\u043B\u044C\u043D\u044B\u0439 \u043A\u043E\u043D\u0442\u0440\u043E\u043B\u043B\u0435\u0440 \u043E\u0441\u0442\u0430\u043D\u043E\u0432\u043B\u0435\u043D."));
    const user = this.getUser?.();
    if (!user?.id) return Err(new Error("\u0422\u0440\u0435\u0431\u0443\u0435\u0442\u0441\u044F \u0432\u0445\u043E\u0434 \u0432 \u0420\u0418\u041C."));
    const userId = String(user.id);
    const sequence = ++this.profileLoadSequence;
    const isCurrent = () => this.isCurrentProfileRequest(userId, sequence);
    const { data, error } = await this.client.from("profiles").select("*").eq("id", userId).maybeSingle();
    if (!isCurrent()) return Err(new Error("\u0421\u0435\u0430\u043D\u0441 \u0438\u0437\u043C\u0435\u043D\u0438\u043B\u0441\u044F \u0432\u043E \u0432\u0440\u0435\u043C\u044F \u0437\u0430\u0433\u0440\u0443\u0437\u043A\u0438 \u043F\u0440\u043E\u0444\u0438\u043B\u044F."));
    if (error) return Err(error);
    if (data?.id != null && String(data.id) !== userId) return Err(new Error("\u041F\u043E\u043B\u0443\u0447\u0435\u043D \u043F\u0440\u043E\u0444\u0438\u043B\u044C \u0434\u0440\u0443\u0433\u043E\u0433\u043E \u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u044F."));
    const privateResult = await this.client.from("profile_private_details").select("birth_date,birth_date_visibility").eq("user_id", userId).maybeSingle();
    if (!isCurrent()) return Err(new Error("\u0421\u0435\u0430\u043D\u0441 \u0438\u0437\u043C\u0435\u043D\u0438\u043B\u0441\u044F \u0432\u043E \u0432\u0440\u0435\u043C\u044F \u0437\u0430\u0433\u0440\u0443\u0437\u043A\u0438 \u043F\u0440\u0438\u0432\u0430\u0442\u043D\u044B\u0445 \u0434\u0430\u043D\u043D\u044B\u0445."));
    if (privateResult.error) {
      this.logger?.warn?.("profile.private_details.load_failed", { message: privateResult.error.message });
      this.privateDetails = null;
    } else this.privateDetails = privateResult.data || null;
    if (!data) return Ok(null);
    const profile = { ...this.getProfile?.() || {}, ...data || {} };
    if (profile.avatar_path) {
      try {
        const { data: signed } = await this.client.storage.from("avatars").createSignedUrl(profile.avatar_path, 3600);
        if (!isCurrent()) return Err(new Error("\u0421\u0435\u0430\u043D\u0441 \u0438\u0437\u043C\u0435\u043D\u0438\u043B\u0441\u044F \u0432\u043E \u0432\u0440\u0435\u043C\u044F \u0437\u0430\u0433\u0440\u0443\u0437\u043A\u0438 \u0430\u0432\u0430\u0442\u0430\u0440\u0430."));
        if (signed?.signedUrl) {
          profile.avatar_url = signed.signedUrl;
          profile.avatar_display_url = signed.signedUrl;
        }
      } catch {
      }
    }
    if (!isCurrent()) return Err(new Error("\u0421\u0435\u0430\u043D\u0441 \u0438\u0437\u043C\u0435\u043D\u0438\u043B\u0441\u044F \u0434\u043E \u043F\u0440\u0438\u043C\u0435\u043D\u0435\u043D\u0438\u044F \u043F\u0440\u043E\u0444\u0438\u043B\u044F."));
    try {
      this.setProfile?.(profile);
    } catch {
    }
    return Ok(profile);
  }
  async open() {
    if (this.disposed) return Err(new Error("\u041F\u0440\u043E\u0444\u0438\u043B\u044C\u043D\u044B\u0439 \u043A\u043E\u043D\u0442\u0440\u043E\u043B\u043B\u0435\u0440 \u043E\u0441\u0442\u0430\u043D\u043E\u0432\u043B\u0435\u043D."));
    const userId = String(this.getUser?.()?.id || "");
    const result = await this.loadProfile();
    if (this.disposed || String(this.getUser?.()?.id || "") !== userId) return Err(new Error("\u0421\u0435\u0430\u043D\u0441 \u0438\u0437\u043C\u0435\u043D\u0438\u043B\u0441\u044F \u043F\u0440\u0438 \u043E\u0442\u043A\u0440\u044B\u0442\u0438\u0438 \u043F\u0440\u043E\u0444\u0438\u043B\u044F."));
    if (!result.ok) {
      this.notify(result.error?.message || "\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u0437\u0430\u0433\u0440\u0443\u0437\u0438\u0442\u044C \u043F\u0440\u043E\u0444\u0438\u043B\u044C");
      return result;
    }
    const p = result.value || {};
    const avatar = p.avatar_display_url || p.avatar_url || "";
    const roleLine = this.isImperator?.() ? "\u269C \u0418\u043C\u043F\u0435\u0440\u0430\u0442\u043E\u0440" : `\u0420\u0435\u0433\u0438\u0441\u0442\u0440\u0430\u0446\u0438\u043E\u043D\u043D\u044B\u0439 \u2116 ${p.member_number ?? "\u2014"}`;
    const name = p.display_name || p.username || "\u041F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u044C";
    const html = `
      <div class="rim-profile-editor">
        <header class="rim-profile-hero">
          <button class="rim-profile-avatar" id="rimProfileAvatarTap" type="button" aria-label="\u0418\u0437\u043C\u0435\u043D\u0438\u0442\u044C \u0444\u043E\u0442\u043E\u0433\u0440\u0430\u0444\u0438\u044E \u043F\u0440\u043E\u0444\u0438\u043B\u044F">
            ${avatar ? `<img src="${escapeHtml(avatar)}" alt="">` : `<span>${escapeHtml(initials(name))}</span>`}
            <span class="rim-profile-avatar-edit" aria-hidden="true">\uFF0B</span>
          </button>
          <div class="rim-profile-identity">
            <span class="rim-profile-eyebrow">\u0412\u0410\u0428 \u041F\u0420\u041E\u0424\u0418\u041B\u042C RIM</span>
            <h2>${escapeHtml(name)}</h2>
            <div class="rim-profile-username">@${escapeHtml(p.username || "")}</div>
            <div class="rim-profile-badges">
              <span class="rim-profile-badge">${escapeHtml(roleLine)}</span>
              ${p.member_number != null ? `<span class="rim-profile-badge">\u2116 ${escapeHtml(p.member_number)}</span>` : ""}
            </div>
          </div>
        </header>
        <div class="rim-profile-toolbar">
          <button class="rim-profile-tool" type="button" data-rim-profile-action="member-card"><span aria-hidden="true">\u{1FAAA}</span><b>\u0423\u0434\u043E\u0441\u0442\u043E\u0432\u0435\u0440\u0435\u043D\u0438\u0435</b></button>
          <button class="rim-profile-tool" type="button" data-rim-profile-action="sign-out"><span aria-hidden="true">\u21AA</span><b>\u0412\u044B\u0439\u0442\u0438</b></button>
        </div>
        <section class="rim-profile-section">
          <div class="rim-profile-section-heading"><span class="rim-profile-section-icon" aria-hidden="true">\u2726</span><div><h3>\u041B\u0438\u0447\u043D\u044B\u0435 \u0434\u0430\u043D\u043D\u044B\u0435</h3><p>\u041A\u0430\u043A \u0432\u0430\u0441 \u0432\u0438\u0434\u044F\u0442 \u0434\u0440\u0443\u0433\u0438\u0435 \u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u0438</p></div></div>
          <label class="rim-profile-field-label" for="editDisplayName">\u041E\u0442\u043E\u0431\u0440\u0430\u0436\u0430\u0435\u043C\u043E\u0435 \u0438\u043C\u044F</label>
          <input class="field rim-profile-field" id="editDisplayName" maxlength="40" autocomplete="name" value="${escapeHtml(p.display_name || "")}">
          <label class="rim-profile-field-label" for="editUsername">\u0418\u043C\u044F \u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u044F</label>
          <div class="rim-profile-username-field"><span>@</span><input class="field rim-profile-field" id="editUsername" maxlength="24" autocapitalize="none" spellcheck="false" value="${escapeHtml(p.username || "")}"></div>
          <label class="rim-profile-field-label" for="editBio">\u041E \u0441\u0435\u0431\u0435</label>
          <textarea class="field rim-profile-field" id="editBio" rows="4" maxlength="500" placeholder="\u0420\u0430\u0441\u0441\u043A\u0430\u0436\u0438\u0442\u0435 \u043D\u0435\u043C\u043D\u043E\u0433\u043E \u043E \u0441\u0435\u0431\u0435\u2026">${escapeHtml(p.bio || "")}</textarea>
          <div class="rim-profile-field-hint">\u0414\u043E 500 \u0441\u0438\u043C\u0432\u043E\u043B\u043E\u0432. \u041D\u0435 \u0434\u043E\u0431\u0430\u0432\u043B\u044F\u0439\u0442\u0435 \u0441\u044E\u0434\u0430 \u043B\u0438\u0447\u043D\u044B\u0435 \u0434\u0430\u043D\u043D\u044B\u0435, \u043A\u043E\u0442\u043E\u0440\u044B\u043C\u0438 \u043D\u0435 \u0445\u043E\u0442\u0438\u0442\u0435 \u0434\u0435\u043B\u0438\u0442\u044C\u0441\u044F.</div>
        </section>
        <section class="rim-profile-section">
          <div class="rim-profile-section-heading"><span class="rim-profile-section-icon" aria-hidden="true">\u25C9</span><div><h3>\u0414\u0430\u0442\u0430 \u0440\u043E\u0436\u0434\u0435\u043D\u0438\u044F</h3><p>\u0423\u043F\u0440\u0430\u0432\u043B\u044F\u0439\u0442\u0435 \u0432\u0438\u0434\u0438\u043C\u043E\u0441\u0442\u044C\u044E \u043E\u0442\u0434\u0435\u043B\u044C\u043D\u043E \u043E\u0442 \u043F\u0440\u043E\u0444\u0438\u043B\u044F</p></div></div>
          <label class="rim-profile-field-label" for="editBirthDate">\u0414\u0430\u0442\u0430 \u0440\u043E\u0436\u0434\u0435\u043D\u0438\u044F</label>
          <input class="field rim-profile-field" id="editBirthDate" type="date" min="1900-01-01" max="${(/* @__PURE__ */ new Date()).toISOString().slice(0, 10)}" value="${escapeHtml(this.privateDetails?.birth_date || "")}">
          <label class="rim-profile-field-label" for="editBirthDateVisibility">\u041A\u043E\u043C\u0443 \u043F\u043E\u043A\u0430\u0437\u044B\u0432\u0430\u0442\u044C \u0434\u0430\u0442\u0443 \u0440\u043E\u0436\u0434\u0435\u043D\u0438\u044F</label>
          <select class="field rim-profile-field" id="editBirthDateVisibility">
            <option value="private" ${this.privateDetails?.birth_date_visibility === "private" || !this.privateDetails?.birth_date_visibility ? "selected" : ""}>\u0422\u043E\u043B\u044C\u043A\u043E \u043C\u043D\u0435</option>
            <option value="contacts" ${this.privateDetails?.birth_date_visibility === "contacts" ? "selected" : ""}>\u041C\u043E\u0438\u043C \u0441\u043E\u0431\u0435\u0441\u0435\u0434\u043D\u0438\u043A\u0430\u043C</option>
            <option value="public" ${this.privateDetails?.birth_date_visibility === "public" ? "selected" : ""}>\u0412\u0441\u0435\u043C \u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u044F\u043C RIM</option>
          </select>
          <div class="rim-profile-field-hint">\u041F\u043E \u0443\u043C\u043E\u043B\u0447\u0430\u043D\u0438\u044E \u0434\u0430\u0442\u0430 \u0440\u043E\u0436\u0434\u0435\u043D\u0438\u044F \u0441\u043A\u0440\u044B\u0442\u0430 \u0438 \u0445\u0440\u0430\u043D\u0438\u0442\u0441\u044F \u0432 \u043E\u0442\u0434\u0435\u043B\u044C\u043D\u043E\u0439 \u0442\u0430\u0431\u043B\u0438\u0446\u0435.</div>
        </section>
        <section class="rim-profile-section">
          <div class="rim-profile-section-heading"><span class="rim-profile-section-icon" aria-hidden="true">\u25C8</span><div><h3>\u041E\u0444\u043E\u0440\u043C\u043B\u0435\u043D\u0438\u0435 \u0438\u043C\u0435\u043D\u0438</h3><p>\u0410\u043A\u0446\u0435\u043D\u0442\u043D\u044B\u0439 \u0446\u0432\u0435\u0442 \u0432\u0430\u0448\u0435\u0433\u043E \u0438\u043C\u0435\u043D\u0438 \u0432 RIM</p></div></div>
          <label class="rim-profile-color-control" for="editNameColor"><span><b>\u0426\u0432\u0435\u0442 \u0438\u043C\u0435\u043D\u0438</b><small>\u041E\u0442\u043E\u0431\u0440\u0430\u0436\u0430\u0435\u0442\u0441\u044F \u0432 \u043F\u043E\u0434\u0434\u0435\u0440\u0436\u0438\u0432\u0430\u0435\u043C\u044B\u0445 \u0441\u043F\u0438\u0441\u043A\u0430\u0445 \u0438 \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u044F\u0445</small></span><input id="editNameColor" type="color" value="${escapeHtml(p.name_color || "#c9a45d")}"></label>
        </section>
        <input class="rim-profile-file-input" type="file" id="avatarFile" accept="image/jpeg,image/png,image/webp,image/gif" aria-label="\u0412\u044B\u0431\u0440\u0430\u0442\u044C \u0444\u043E\u0442\u043E\u0433\u0440\u0430\u0444\u0438\u044E \u043F\u0440\u043E\u0444\u0438\u043B\u044F">
        <footer class="rim-profile-footer">
          <button class="action-btn" type="button" data-rim-profile-action="close">\u041E\u0442\u043C\u0435\u043D\u0430</button>
          <button class="primary-btn" type="button" data-rim-profile-action="save">\u0421\u043E\u0445\u0440\u0430\u043D\u0438\u0442\u044C \u0438\u0437\u043C\u0435\u043D\u0435\u043D\u0438\u044F</button>
        </footer>
      </div>
    `;
    this.showModal(html);
    const modal = this.document?.getElementById("modalRoot")?.querySelector(".modal") || this.document?.querySelector("#modalRoot .modal");
    if (modal !== this.boundModal) {
      this.boundModal?.removeEventListener?.("click", this.handleModalAction);
      this.boundModal = modal || null;
      this.boundModal?.addEventListener?.("click", this.handleModalAction);
    }
    queueMicrotask(() => {
      const doc = this.document;
      if (!doc) return;
      const tap = doc.getElementById("rimProfileAvatarTap");
      const input = doc.getElementById("avatarFile");
      tap?.addEventListener?.("click", () => input?.click());
      input?.addEventListener?.("change", () => {
        const selected = input.files?.[0];
        if (!selected || !tap) return;
        try {
          if (this.previewUrl) URL.revokeObjectURL(this.previewUrl);
          this.previewUrl = URL.createObjectURL(selected);
          const image = doc.createElement("img");
          image.src = this.previewUrl;
          image.alt = "\u041F\u0440\u0435\u0434\u043F\u0440\u043E\u0441\u043C\u043E\u0442\u0440 \u0430\u0432\u0430\u0442\u0430\u0440\u0430";
          image.style.cssText = "width:100%;height:100%;object-fit:cover;border-radius:inherit";
          tap.replaceChildren(image);
        } catch (error) {
          this.notify(error instanceof Error ? error.message : String(error || "\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u043F\u043E\u043A\u0430\u0437\u0430\u0442\u044C \u043F\u0440\u0435\u0434\u043F\u0440\u043E\u0441\u043C\u043E\u0442\u0440 \u0430\u0432\u0430\u0442\u0430\u0440\u0430."));
        }
      });
    });
    return result;
  }
  async openPublicProfile(profileId) {
    const id = String(profileId?.id || profileId || "").trim();
    if (!id) return Err(new Error("\u041D\u0435 \u0443\u043A\u0430\u0437\u0430\u043D \u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u044C."));
    if (this.disposed) return Err(new Error("\u041F\u0440\u043E\u0444\u0438\u043B\u044C\u043D\u044B\u0439 \u043A\u043E\u043D\u0442\u0440\u043E\u043B\u043B\u0435\u0440 \u043E\u0441\u0442\u0430\u043D\u043E\u0432\u043B\u0435\u043D."));
    const sequence = ++this.publicProfileSequence;
    const isCurrent = () => !this.disposed && this.publicProfileSequence === sequence;
    try {
      const { data, error } = await this.client.from("profiles").select("id,username,display_name,avatar_url,avatar_path,bio,member_number,created_at,name_color").eq("id", id).maybeSingle();
      if (!isCurrent()) return Err(new Error("\u0417\u0430\u043F\u0440\u043E\u0441 \u043F\u0443\u0431\u043B\u0438\u0447\u043D\u043E\u0433\u043E \u043F\u0440\u043E\u0444\u0438\u043B\u044F \u0443\u0441\u0442\u0430\u0440\u0435\u043B."));
      if (error) return Err(error);
      if (!data) return Err(new Error("\u041F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u044C \u043D\u0435 \u043D\u0430\u0439\u0434\u0435\u043D."));
      let avatar = data.avatar_url || "";
      if (data.avatar_path) {
        try {
          const { data: signed } = await this.client.storage.from("avatars").createSignedUrl(data.avatar_path, 3600);
          if (!isCurrent()) return Err(new Error("\u0417\u0430\u043F\u0440\u043E\u0441 \u043F\u0443\u0431\u043B\u0438\u0447\u043D\u043E\u0433\u043E \u043F\u0440\u043E\u0444\u0438\u043B\u044F \u0443\u0441\u0442\u0430\u0440\u0435\u043B."));
          if (signed?.signedUrl) avatar = signed.signedUrl;
        } catch {
        }
      }
      if (!isCurrent()) return Err(new Error("\u0417\u0430\u043F\u0440\u043E\u0441 \u043F\u0443\u0431\u043B\u0438\u0447\u043D\u043E\u0433\u043E \u043F\u0440\u043E\u0444\u0438\u043B\u044F \u0443\u0441\u0442\u0430\u0440\u0435\u043B."));
      const name = data.display_name || data.username || "\u041F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u044C RIM";
      const created = data.created_at ? new Date(data.created_at).toLocaleDateString("ru-RU", { year: "numeric", month: "long" }) : "";
      const avatarMarkup = avatar ? `<img src="${escapeHtml(avatar)}" alt="">` : `<span>${escapeHtml(initials(name))}</span>`;
      this.showModal(`
        <article class="rim-public-profile rim-tg-profile">
          <div class="rim-public-profile-topbar">
            <button type="button" class="rim-public-profile-back" data-rim-profile-action="close" aria-label="\u041D\u0430\u0437\u0430\u0434">\u2039</button>
            <span>\u041F\u0440\u043E\u0444\u0438\u043B\u044C</span>
            <span class="rim-public-profile-topbar-spacer" aria-hidden="true"></span>
          </div>
          <header class="rim-tg-profile-hero">
            <div class="rim-tg-profile-cover-art" aria-hidden="true"><span>\u2726</span><span>\u2744</span><span>\u2727</span></div>
            <div class="rim-tg-profile-identity">
              <div class="rim-public-profile-avatar">${avatarMarkup}</div>
              <div class="rim-tg-profile-copy">
                <h2>${escapeHtml(name)}</h2>
                <p>@${escapeHtml(data.username || "username \u043D\u0435 \u0443\u043A\u0430\u0437\u0430\u043D")}</p>
                ${data.member_number != null ? `<span class="rim-profile-badge">\u0423\u0447\u0430\u0441\u0442\u043D\u0438\u043A \u2116 ${escapeHtml(data.member_number)}</span>` : ""}
              </div>
            </div>
            <button class="rim-tg-profile-message" type="button" data-rim-profile-action="message" data-user-id="${escapeHtml(data.id)}" aria-label="\u041D\u0430\u043F\u0438\u0441\u0430\u0442\u044C \u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u044E"><span aria-hidden="true">\u2709</span></button>
          </header>
          <section class="rim-tg-profile-details" aria-label="\u0418\u043D\u0444\u043E\u0440\u043C\u0430\u0446\u0438\u044F \u043E \u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u0435">
            <div class="rim-tg-profile-section-title">\u0418\u043D\u0444\u043E\u0440\u043C\u0430\u0446\u0438\u044F</div>
            <div class="rim-tg-profile-row">
              <span class="rim-tg-profile-row-icon" aria-hidden="true">@</span>
              <div class="rim-tg-profile-row-copy"><b>@${escapeHtml(data.username || "\u2014")}</b><small>\u0418\u043C\u044F \u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u044F</small></div>
              <button class="rim-tg-profile-copy" type="button" data-rim-profile-action="copy-username" data-username="${escapeHtml(data.username || "")}" aria-label="\u0421\u043A\u043E\u043F\u0438\u0440\u043E\u0432\u0430\u0442\u044C username" ${data.username ? "" : "disabled"}>\u25A2</button>
            </div>
            <div class="rim-tg-profile-row">
              <span class="rim-tg-profile-row-icon" aria-hidden="true">\u2726</span>
              <div class="rim-tg-profile-row-copy"><b>${escapeHtml(created || "\u2014")}</b><small>\u0412 RIM \u0441</small></div>
            </div>
            <div class="rim-tg-profile-row rim-tg-profile-id-row">
              <span class="rim-tg-profile-row-icon" aria-hidden="true">\u2318</span>
              <div class="rim-tg-profile-row-copy"><b title="${escapeHtml(data.id)}">${escapeHtml(String(data.id).slice(0, 8))}\u2026</b><small>ID \u043F\u0440\u043E\u0444\u0438\u043B\u044F</small></div>
              <button class="rim-tg-profile-copy" type="button" data-rim-profile-action="copy-profile-id" data-profile-id="${escapeHtml(data.id)}" aria-label="\u0421\u043A\u043E\u043F\u0438\u0440\u043E\u0432\u0430\u0442\u044C ID \u043F\u0440\u043E\u0444\u0438\u043B\u044F">\u25A2</button>
            </div>
            ${data.member_number != null ? `<div class="rim-tg-profile-row"><span class="rim-tg-profile-row-icon" aria-hidden="true">\u2116</span><div class="rim-tg-profile-row-copy"><b>${escapeHtml(data.member_number)}</b><small>\u0420\u0435\u0433\u0438\u0441\u0442\u0440\u0430\u0446\u0438\u043E\u043D\u043D\u044B\u0439 \u043D\u043E\u043C\u0435\u0440</small></div></div>` : ""}
            <div class="rim-tg-profile-about">
              <b>\u041E \u0441\u0435\u0431\u0435</b>
              <p>${escapeHtml(data.bio || "\u041F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u044C \u043F\u043E\u043A\u0430 \u043D\u0438\u0447\u0435\u0433\u043E \u043D\u0435 \u0440\u0430\u0441\u0441\u043A\u0430\u0437\u0430\u043B \u043E \u0441\u0435\u0431\u0435.")}</p>
            </div>
          </section>
          <section class="rim-tg-profile-actions" aria-label="\u0414\u0435\u0439\u0441\u0442\u0432\u0438\u044F \u0441 \u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u0435\u043C">
            <button class="rim-profile-tool" type="button" data-rim-profile-action="secret-chat" data-user-id="${escapeHtml(data.id)}"><span aria-hidden="true">\u{1F512}</span><b>\u0421\u0435\u043A\u0440\u0435\u0442\u043D\u044B\u0439 \u0447\u0430\u0442</b></button>
            <button class="rim-profile-tool" type="button" data-rim-profile-action="add-to-group" data-user-id="${escapeHtml(data.id)}" data-username="${escapeHtml(data.username || "")}"><span aria-hidden="true">\uFF0B</span><b>\u0414\u043E\u0431\u0430\u0432\u0438\u0442\u044C \u0432 \u0433\u0440\u0443\u043F\u043F\u0443</b></button>
          </section>
        </article>`);
      const modal = this.document?.getElementById("modalRoot")?.querySelector(".modal") || this.document?.querySelector("#modalRoot .modal");
      if (modal !== this.boundModal) {
        this.boundModal?.removeEventListener?.("click", this.handleModalAction);
        this.boundModal = modal || null;
        this.boundModal?.addEventListener?.("click", this.handleModalAction);
      }
      return Ok(data);
    } catch (error) {
      if (!isCurrent()) return Err(new Error("\u0417\u0430\u043F\u0440\u043E\u0441 \u043F\u0443\u0431\u043B\u0438\u0447\u043D\u043E\u0433\u043E \u043F\u0440\u043E\u0444\u0438\u043B\u044F \u0443\u0441\u0442\u0430\u0440\u0435\u043B."));
      this.notify(error instanceof Error ? error.message : String(error || "\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u043E\u0442\u043A\u0440\u044B\u0442\u044C \u043F\u0440\u043E\u0444\u0438\u043B\u044C \u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u044F."));
      return Err(error);
    }
  }
  dispose() {
    this.disposed = true;
    this.profileLoadSequence += 1;
    this.publicProfileSequence += 1;
    this.ensureInFlight.clear();
    this.boundModal?.removeEventListener?.("click", this.handleModalAction);
    this.boundModal = null;
    if (this.previewUrl) {
      try {
        URL.revokeObjectURL(this.previewUrl);
      } catch {
      }
      this.previewUrl = null;
    }
  }
  async saveFromDom() {
    if (this.disposed) return Err(new Error("\u041F\u0440\u043E\u0444\u0438\u043B\u044C\u043D\u044B\u0439 \u043A\u043E\u043D\u0442\u0440\u043E\u043B\u043B\u0435\u0440 \u043E\u0441\u0442\u0430\u043D\u043E\u0432\u043B\u0435\u043D."));
    const user = this.getUser?.();
    if (!user?.id) return Err(new Error("\u0422\u0440\u0435\u0431\u0443\u0435\u0442\u0441\u044F \u0432\u0445\u043E\u0434 \u0432 \u0420\u0418\u041C."));
    const userId = String(user.id);
    const isCurrentUser = () => !this.disposed && String(this.getUser?.()?.id || "") === userId;
    if (!this.document) return Err(new Error("\u0420\u0435\u0434\u0430\u043A\u0442\u043E\u0440 \u043F\u0440\u043E\u0444\u0438\u043B\u044F \u043D\u0435\u0434\u043E\u0441\u0442\u0443\u043F\u0435\u043D."));
    const fieldValue = (id) => {
      const field = this.document?.getElementById(id);
      return String(field?.value || "");
    };
    const displayName = fieldValue("editDisplayName").trim();
    const username = fieldValue("editUsername").trim().toLowerCase();
    const bio = fieldValue("editBio").trim();
    const birthDate = fieldValue("editBirthDate").trim();
    const birthDateVisibility = fieldValue("editBirthDateVisibility") || "private";
    if (birthDateVisibility !== "private" && birthDateVisibility !== "contacts" && birthDateVisibility !== "public") {
      return Err(new Error("\u0412\u044B\u0431\u0435\u0440\u0438\u0442\u0435 \u0434\u043E\u043F\u0443\u0441\u0442\u0438\u043C\u044B\u0439 \u0440\u0435\u0436\u0438\u043C \u0432\u0438\u0434\u0438\u043C\u043E\u0441\u0442\u0438 \u0434\u0430\u0442\u044B \u0440\u043E\u0436\u0434\u0435\u043D\u0438\u044F."));
    }
    const nameColor = fieldValue("editNameColor") || null;
    if (nameColor && !/^#[0-9a-f]{6}$/i.test(nameColor)) return Err(new Error("\u0412\u044B\u0431\u0435\u0440\u0438\u0442\u0435 \u043A\u043E\u0440\u0440\u0435\u043A\u0442\u043D\u044B\u0439 \u0446\u0432\u0435\u0442 \u0438\u043C\u0435\u043D\u0438."));
    const file = this.document.getElementById("avatarFile")?.files?.[0] || null;
    if (!displayName || displayName.length > 40) return Err(new Error("\u0418\u043C\u044F \u0434\u043E\u043B\u0436\u043D\u043E \u0441\u043E\u0434\u0435\u0440\u0436\u0430\u0442\u044C \u043E\u0442 1 \u0434\u043E 40 \u0441\u0438\u043C\u0432\u043E\u043B\u043E\u0432."));
    if (bio.length > 500) return Err(new Error("\u041E\u043F\u0438\u0441\u0430\u043D\u0438\u0435 \xAB\u041E \u0441\u0435\u0431\u0435\xBB \u043D\u0435 \u0434\u043E\u043B\u0436\u043D\u043E \u043F\u0440\u0435\u0432\u044B\u0448\u0430\u0442\u044C 500 \u0441\u0438\u043C\u0432\u043E\u043B\u043E\u0432."));
    if (birthDate) {
      const parsed = /* @__PURE__ */ new Date(birthDate + "T00:00:00.000Z");
      if (!/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(birthDate) || Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== birthDate || birthDate < "1900-01-01" || birthDate > (/* @__PURE__ */ new Date()).toISOString().slice(0, 10)) return Err(new Error("\u0423\u043A\u0430\u0436\u0438\u0442\u0435 \u043A\u043E\u0440\u0440\u0435\u043A\u0442\u043D\u0443\u044E \u0434\u0430\u0442\u0443 \u0440\u043E\u0436\u0434\u0435\u043D\u0438\u044F \u043D\u0435 \u043F\u043E\u0437\u0434\u043D\u0435\u0435 \u0441\u0435\u0433\u043E\u0434\u043D\u044F\u0448\u043D\u0435\u0433\u043E \u0434\u043D\u044F."));
    }
    if (!/^[a-z0-9_]{3,24}$/i.test(username)) {
      return Err(new Error("Username \u0434\u043E\u043B\u0436\u0435\u043D \u0441\u043E\u0434\u0435\u0440\u0436\u0430\u0442\u044C 3\u201324 \u0441\u0438\u043C\u0432\u043E\u043B\u0430: \u043B\u0430\u0442\u0438\u043D\u0438\u0446\u0430, \u0446\u0438\u0444\u0440\u044B, _."));
    }
    return this.exclusive("profile-save", async () => {
      if (!isCurrentUser()) return Err(new Error("\u0421\u0435\u0430\u043D\u0441 \u0438\u0437\u043C\u0435\u043D\u0438\u043B\u0441\u044F \u0434\u043E \u0441\u043E\u0445\u0440\u0430\u043D\u0435\u043D\u0438\u044F \u043F\u0440\u043E\u0444\u0438\u043B\u044F."));
      const patch = {
        display_name: displayName,
        username,
        bio
      };
      if (nameColor) patch.name_color = nameColor;
      if (file) {
        const processedAvatar = await prepareAvatarImage(file, { documentRef: this.document || void 0 });
        if (!processedAvatar) return Err(new Error("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u043F\u043E\u0434\u0433\u043E\u0442\u043E\u0432\u0438\u0442\u044C \u0438\u0437\u043E\u0431\u0440\u0430\u0436\u0435\u043D\u0438\u0435 \u0430\u0432\u0430\u0442\u0430\u0440\u0430."));
        const avatarName = "name" in processedAvatar ? processedAvatar.name : "";
        const ext = processedAvatar.type === "image/webp" ? "webp" : (avatarName?.split(".").pop() || "jpg").toLowerCase();
        if (!isCurrentUser()) return Err(new Error("\u0421\u0435\u0430\u043D\u0441 \u0438\u0437\u043C\u0435\u043D\u0438\u043B\u0441\u044F \u0434\u043E \u0437\u0430\u0433\u0440\u0443\u0437\u043A\u0438 \u0430\u0432\u0430\u0442\u0430\u0440\u0430."));
        const path = `${userId}/${crypto.randomUUID()}.${ext}`;
        const { error: up } = await this.client.storage.from("avatars").upload(path, processedAvatar, {
          contentType: processedAvatar.type || "image/jpeg",
          upsert: false
        });
        if (up) return Err(up);
        patch.avatar_path = path;
      }
      if (!isCurrentUser()) return Err(new Error("\u0421\u0435\u0430\u043D\u0441 \u0438\u0437\u043C\u0435\u043D\u0438\u043B\u0441\u044F \u0434\u043E \u0437\u0430\u043F\u0438\u0441\u0438 \u043F\u0440\u043E\u0444\u0438\u043B\u044F."));
      const { data, error } = await this.client.from("profiles").update(patch).eq("id", userId).select().single();
      if (!isCurrentUser()) return Err(new Error("\u0421\u0435\u0430\u043D\u0441 \u0438\u0437\u043C\u0435\u043D\u0438\u043B\u0441\u044F \u0432\u043E \u0432\u0440\u0435\u043C\u044F \u0441\u043E\u0445\u0440\u0430\u043D\u0435\u043D\u0438\u044F \u043F\u0440\u043E\u0444\u0438\u043B\u044F."));
      if (error) return Err(error);
      const { error: privateError } = await this.client.from("profile_private_details").upsert({ user_id: userId, birth_date: birthDate || null, birth_date_visibility: birthDateVisibility, updated_at: (/* @__PURE__ */ new Date()).toISOString() }, { onConflict: "user_id" });
      if (!isCurrentUser()) return Err(new Error("\u0421\u0435\u0430\u043D\u0441 \u0438\u0437\u043C\u0435\u043D\u0438\u043B\u0441\u044F \u0432\u043E \u0432\u0440\u0435\u043C\u044F \u0441\u043E\u0445\u0440\u0430\u043D\u0435\u043D\u0438\u044F \u043F\u0440\u0438\u0432\u0430\u0442\u043D\u044B\u0445 \u0434\u0430\u043D\u043D\u044B\u0445."));
      if (privateError) {
        this.logger?.warn?.("profile.private_details.save_failed", { message: privateError.message });
        return Err(new Error("\u041E\u0441\u043D\u043E\u0432\u043D\u044B\u0435 \u0434\u0430\u043D\u043D\u044B\u0435 \u0441\u043E\u0445\u0440\u0430\u043D\u0435\u043D\u044B, \u043D\u043E \u0434\u0430\u0442\u0430 \u0440\u043E\u0436\u0434\u0435\u043D\u0438\u044F \u043D\u0435 \u0441\u043E\u0445\u0440\u0430\u043D\u0435\u043D\u0430: " + privateError.message));
      }
      this.privateDetails = { birth_date: birthDate || null, birth_date_visibility: birthDateVisibility };
      const next = { ...this.getProfile?.() || {}, ...data };
      if (next.avatar_path) {
        try {
          const { data: signed } = await this.client.storage.from("avatars").createSignedUrl(next.avatar_path, 3600);
          if (signed?.signedUrl) {
            next.avatar_url = signed.signedUrl;
            next.avatar_display_url = signed.signedUrl;
          }
        } catch {
        }
      }
      if (!isCurrentUser()) return Err(new Error("\u0421\u0435\u0430\u043D\u0441 \u0438\u0437\u043C\u0435\u043D\u0438\u043B\u0441\u044F \u0434\u043E \u043F\u0440\u0438\u043C\u0435\u043D\u0435\u043D\u0438\u044F \u0441\u043E\u0445\u0440\u0430\u043D\u0451\u043D\u043D\u043E\u0433\u043E \u043F\u0440\u043E\u0444\u0438\u043B\u044F."));
      try {
        this.setProfile?.(next);
      } catch {
      }
      if (this.previewUrl) {
        try {
          URL.revokeObjectURL(this.previewUrl);
        } catch {
        }
        this.previewUrl = null;
      }
      this.closeModal?.();
      this.notify("\u041F\u0440\u043E\u0444\u0438\u043B\u044C \u0441\u043E\u0445\u0440\u0430\u043D\u0451\u043D.");
      return Ok(next);
    });
  }
}
export {
  ProfileController
};
