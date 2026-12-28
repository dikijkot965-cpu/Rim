function errorMessage(error) {
  if (error instanceof Error) return error.message;
  if (typeof error === "object" && error !== null && "message" in error && typeof error.message === "string") return error.message;
  return String(error);
}
class ZladenSettingsController {
  service;
  isOwner;
  notify;
  document;
  window;
  root = null;
  previewUrl = null;
  constructor({ service, isOwner = () => false, notify = () => {
  }, documentRef = globalThis.document, windowRef = globalThis.window }) {
    this.service = service;
    this.isOwner = isOwner;
    this.notify = notify;
    this.document = documentRef;
    this.window = windowRef;
  }
  async open() {
    if (!this.isOwner?.()) {
      this.notify("\u041D\u0430\u0441\u0442\u0440\u043E\u0439\u043A\u0438 \u0417\u043B\u044B\u0434\u0438 \u0434\u043E\u0441\u0442\u0443\u043F\u043D\u044B \u0442\u043E\u043B\u044C\u043A\u043E \u0432\u043B\u0430\u0434\u0435\u043B\u044C\u0446\u0443 \u0420\u0418\u041C\u0430.");
      return false;
    }
    this.window?.openToolsPage?.();
    const documentRef = this.document;
    if (!documentRef) return false;
    const section = documentRef.getElementById("toolsSection");
    const host = section?.querySelector?.(".rim-section-body") || section;
    if (!host) return false;
    this.root = documentRef.createElement("section");
    this.root.className = "rim-zladen-settings";
    this.root.innerHTML = `
      <style>
        .rim-zladen-settings{padding:16px;color:var(--text-primary,#eee);max-width:760px;margin:auto}
        .rim-zladen-settings-head{display:flex;gap:14px;align-items:center;margin-bottom:20px}
        .rim-zladen-settings-head button,.rim-zladen-settings-form button{border:1px solid var(--border-color,#555);border-radius:12px;padding:11px 15px;background:var(--surface-2,#222);color:inherit}
        .rim-zladen-settings-head small{display:block;opacity:.7}
        .rim-zladen-settings-form{display:grid;gap:14px;max-width:520px}
        .rim-zladen-settings-form label{display:grid;gap:7px}
        .rim-zladen-settings-form input{width:100%;box-sizing:border-box;padding:12px;border:1px solid var(--border-color,#555);border-radius:10px;background:var(--surface-1,#171717);color:inherit}
        .rim-zladen-avatar-row{display:flex;align-items:center;gap:16px;margin:4px 0 8px}
        .rim-zladen-avatar-preview{width:92px;height:92px;border-radius:50%;object-fit:cover;background:var(--surface-2,#222);border:1px solid var(--border-color,#555)}
        .rim-zladen-settings-note{opacity:.7;font-size:13px;line-height:1.5}
        .rim-zladen-settings-form button:disabled{opacity:.55;cursor:wait}
      </style>
      <header class="rim-zladen-settings-head"><button type="button" data-zladen-back>\u2190 \u0418\u043D\u0441\u0442\u0440\u0443\u043C\u0435\u043D\u0442\u044B</button><div><b>\u0417\u043B\u044B\u0434\u044F</b><small>\u041F\u0440\u043E\u0444\u0438\u043B\u044C \u0441\u0438\u0441\u0442\u0435\u043C\u043D\u043E\u0433\u043E \u043F\u043E\u043C\u043E\u0449\u043D\u0438\u043A\u0430</small></div></header>
      <form class="rim-zladen-settings-form">
        <div class="rim-zladen-avatar-row"><img class="rim-zladen-avatar-preview" data-zladen-avatar-preview alt="\u0410\u0432\u0430\u0442\u0430\u0440 \u0417\u043B\u044B\u0434\u0438"><div><b>\u0410\u0432\u0430\u0442\u0430\u0440 \u0417\u043B\u044B\u0434\u0438</b><p class="rim-zladen-settings-note">JPG, PNG \u0438\u043B\u0438 WebP, \u0434\u043E 3 \u041C\u0411.</p></div></div>
        <label>\u0418\u043C\u044F<input name="display_name" maxlength="40" required autocomplete="off"></label>
        <label>Username<input name="username" maxlength="35" required placeholder="zladen_bot" autocomplete="off"></label>
        <label>\u0418\u0437\u043C\u0435\u043D\u0438\u0442\u044C \u0430\u0432\u0430\u0442\u0430\u0440<input name="avatar" type="file" accept="image/png,image/jpeg,image/webp"></label>
        <button type="submit" data-zladen-save>\u0421\u043E\u0445\u0440\u0430\u043D\u0438\u0442\u044C \u043F\u0440\u043E\u0444\u0438\u043B\u044C</button>
        <p class="rim-zladen-settings-note">\u0418\u0437\u043C\u0435\u043D\u0435\u043D\u0438\u044F \u0441\u0438\u043D\u0445\u0440\u043E\u043D\u0438\u0437\u0438\u0440\u0443\u044E\u0442\u0441\u044F \u0441 \u0441\u0438\u0441\u0442\u0435\u043C\u043D\u044B\u043C \u0430\u043A\u043A\u0430\u0443\u043D\u0442\u043E\u043C, \u043F\u0443\u0431\u043B\u0438\u0447\u043D\u043E\u0439 \u043A\u0430\u0440\u0442\u043E\u0447\u043A\u043E\u0439 \u0438 \u0440\u0435\u0435\u0441\u0442\u0440\u043E\u043C \u0431\u043E\u0442\u043E\u0432.</p>
      </form>`;
    host.replaceChildren(this.root);
    this.root.querySelector("[data-zladen-back]")?.addEventListener("click", () => this.window?.openToolsPage?.());
    this.root.querySelector("form")?.addEventListener("submit", (event) => {
      event.preventDefault();
      void this.save();
    });
    const avatarInput = this.root.querySelector('[name="avatar"]');
    avatarInput?.addEventListener("change", () => this.#previewFile(avatarInput.files?.[0]));
    const result = await this.service.getOwnerProfile();
    if (!result.ok) {
      this.notify(errorMessage(result.error) || "\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u0437\u0430\u0433\u0440\u0443\u0437\u0438\u0442\u044C \u043F\u0440\u043E\u0444\u0438\u043B\u044C \u0417\u043B\u044B\u0434\u0438.");
      return false;
    }
    const form = this.root.querySelector("form");
    if (!form) return false;
    const displayNameInput = form.elements.namedItem("display_name");
    const usernameInput = form.elements.namedItem("username");
    if (!displayNameInput || !usernameInput) return false;
    displayNameInput.value = typeof result.value.display_name === "string" ? result.value.display_name : "\u0417\u043B\u044B\u0434\u044F";
    usernameInput.value = typeof result.value.username === "string" ? result.value.username : "zladen_bot";
    const avatarPath = typeof result.value.avatar_path === "string" ? result.value.avatar_path : null;
    const avatarUrl = await this.service.getAvatarPreviewUrl(avatarPath);
    const preview = this.root.querySelector("[data-zladen-avatar-preview]");
    if (preview && avatarUrl) preview.src = avatarUrl;
    return true;
  }
  #previewFile(file) {
    if (!file || !this.root) return;
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 3 * 1024 * 1024) {
      this.notify("\u0412\u044B\u0431\u0435\u0440\u0438\u0442\u0435 JPG, PNG \u0438\u043B\u0438 WebP \u0440\u0430\u0437\u043C\u0435\u0440\u043E\u043C \u0434\u043E 3 \u041C\u0411.");
      return;
    }
    if (this.previewUrl) URL.revokeObjectURL(this.previewUrl);
    this.previewUrl = URL.createObjectURL(file);
    const preview = this.root.querySelector("[data-zladen-avatar-preview]");
    if (preview) preview.src = this.previewUrl;
  }
  async save() {
    const form = this.root?.querySelector("form");
    if (!form) return false;
    const button = form.querySelector("[data-zladen-save]");
    const fileInput = form.elements.namedItem("avatar");
    const displayNameInput = form.elements.namedItem("display_name");
    const usernameInput = form.elements.namedItem("username");
    if (!button || !fileInput || !displayNameInput || !usernameInput) return false;
    const file = fileInput.files?.[0] || null;
    button.disabled = true;
    try {
      const result = await this.service.updateOwnerProfile({
        display_name: displayNameInput.value.trim(),
        username: usernameInput.value.trim(),
        avatarFile: file || void 0
      });
      if (!result.ok) throw result.error;
      this.notify("\u041F\u0440\u043E\u0444\u0438\u043B\u044C \u0417\u043B\u044B\u0434\u0438 \u043E\u0431\u043D\u043E\u0432\u043B\u0451\u043D.");
      return true;
    } catch (error) {
      this.notify(errorMessage(error) || "\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u0441\u043E\u0445\u0440\u0430\u043D\u0438\u0442\u044C \u043F\u0440\u043E\u0444\u0438\u043B\u044C \u0417\u043B\u044B\u0434\u0438.");
      return false;
    } finally {
      button.disabled = false;
    }
  }
  dispose() {
    if (this.previewUrl) URL.revokeObjectURL(this.previewUrl);
    this.previewUrl = null;
    this.root?.remove?.();
    this.root = null;
  }
}
export {
  ZladenSettingsController
};
