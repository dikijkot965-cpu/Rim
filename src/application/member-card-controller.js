import { Err, Ok } from "../core/result.js";
class MemberCardController {
  client;
  getUser;
  getProfile;
  notify;
  showModal;
  window;
  document;
  logger;
  handleAction;
  constructor({
    client,
    getUser,
    getProfile = () => null,
    notify = () => {
    },
    showModal = null,
    windowRef = globalThis.window,
    logger = null
  } = {}) {
    this.client = client;
    this.getUser = getUser;
    this.getProfile = getProfile;
    this.notify = notify;
    this.showModal = showModal || ((html) => this.window?.showModal?.(html));
    this.window = windowRef;
    this.document = windowRef?.document || globalThis.document;
    this.logger = logger;
    this.handleAction = (event) => {
      const target = event.target;
      if (target?.closest?.('[data-rim-member-card-action="close"]')) this.window?.closeModal?.();
    };
  }
  #esc(value) {
    return String(value ?? "").replace(/[&<>"']/g, (ch) => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;"
    })[ch] ?? ch);
  }
  async open() {
    const user = this.getUser?.();
    if (!user?.id) return Err(new Error("\u0422\u0440\u0435\u0431\u0443\u0435\u0442\u0441\u044F \u0432\u0445\u043E\u0434 \u0432 \u0420\u0418\u041C."));
    if (!this.client) return Err(new Error("\u0421\u0435\u0440\u0432\u0438\u0441 \u0443\u0434\u043E\u0441\u0442\u043E\u0432\u0435\u0440\u0435\u043D\u0438\u044F \u0432\u0440\u0435\u043C\u0435\u043D\u043D\u043E \u043D\u0435\u0434\u043E\u0441\u0442\u0443\u043F\u0435\u043D."));
    const { data, error } = await this.client.from("profiles").select("username,display_name,member_number,created_at,name_color").eq("id", user.id).maybeSingle();
    if (error) return Err(error);
    const profile = data || this.getProfile?.() || {};
    let created = "\u2014";
    if (profile.created_at) {
      const date = profile.created_at instanceof Date ? profile.created_at : new Date(profile.created_at);
      if (Number.isFinite(date.getTime())) created = date.toLocaleDateString("ru-RU");
    }
    const name = this.#esc(profile.display_name || profile.username || "\u0423\u0447\u0430\u0441\u0442\u043D\u0438\u043A");
    const number = profile.member_number ?? "\u041D\u0435 \u043F\u0440\u0438\u0441\u0432\u043E\u0435\u043D";
    this.showModal(`<h2 class="modal-title">\u{1FAAA} \u0418\u043C\u043F\u0435\u0440\u0441\u043A\u043E\u0435 \u0443\u0434\u043E\u0441\u0442\u043E\u0432\u0435\u0440\u0435\u043D\u0438\u0435</h2>
      <div class="member-id">
        <span class="seal">\u269C</span>
        <div class="serial">RIM \xB7 MEMBER</div>
        <h2 style="color:var(--gold2);margin:12px 0 5px">${name}</h2>
        <div>@${this.#esc(profile.username || "")}</div>
        <hr style="border-color:var(--border);margin:14px 0">
        <div class="serial">\u0420\u0415\u0413\u0418\u0421\u0422\u0420\u0410\u0426\u0418\u041E\u041D\u041D\u042B\u0419 \u041D\u041E\u041C\u0415\u0420</div>
        <div style="font-size:23px;font-weight:bold;margin:5px 0">${this.#esc(number)}</div>
        <div class="feature-small">\u0412 \u0441\u0438\u0441\u0442\u0435\u043C\u0435 \u0441 ${this.#esc(created)}</div>
      </div>
      <button class="primary-btn" style="width:100%;margin-top:12px" type="button" data-rim-member-card-action="close">\u0417\u0430\u043A\u0440\u044B\u0442\u044C</button>`);
    const modal = this.document?.getElementById?.("modalRoot")?.querySelector?.(".modal") || this.document?.querySelector?.("#modalRoot .modal");
    modal?.addEventListener?.("click", this.handleAction);
    return Ok(profile);
  }
}
export {
  MemberCardController
};
