import { escapeHtml } from "../core/html.js";
const FORM_ID = "rimChannelCreateForm";
const FORM_HTML = '<section class="rim-tweb-channel-create"><header class="rim-tweb-create-heading"><div class="rim-tweb-create-avatar" data-rim-create-avatar-preview aria-hidden="true">\u269C</div><div><h2 class="modal-title">\u0421\u043E\u0437\u0434\u0430\u0442\u044C \u043A\u0430\u043D\u0430\u043B</h2><p>\u041F\u0443\u0431\u043B\u0438\u043A\u0443\u0439\u0442\u0435 \u043D\u043E\u0432\u043E\u0441\u0442\u0438 \u0438 \u043C\u0430\u0442\u0435\u0440\u0438\u0430\u043B\u044B \u0434\u043B\u044F \u043F\u043E\u0434\u043F\u0438\u0441\u0447\u0438\u043A\u043E\u0432.</p></div></header><form id="' + FORM_ID + '" novalidate><label for="rimChannelCreateAvatar">\u0418\u0437\u043E\u0431\u0440\u0430\u0436\u0435\u043D\u0438\u0435 \u043A\u0430\u043D\u0430\u043B\u0430</label><input id="rimChannelCreateAvatar" name="avatar" type="file" accept="image/jpeg,image/png,image/webp,image/gif"><label for="rimChannelCreateTitle">\u041D\u0430\u0437\u0432\u0430\u043D\u0438\u0435 \u043A\u0430\u043D\u0430\u043B\u0430</label><input class="field" id="rimChannelCreateTitle" name="title" maxlength="80" minlength="2" required autocomplete="off" placeholder="\u041D\u0430\u043F\u0440\u0438\u043C\u0435\u0440, \u041D\u043E\u0432\u043E\u0441\u0442\u0438 \u0420\u0418\u041C\u0430"><div class="rim-tweb-create-counter" data-rim-create-title-count>0 / 80</div><label for="rimChannelCreateDescription">\u041E\u043F\u0438\u0441\u0430\u043D\u0438\u0435 <span>(\u043D\u0435\u043E\u0431\u044F\u0437\u0430\u0442\u0435\u043B\u044C\u043D\u043E)</span></label><textarea class="field" id="rimChannelCreateDescription" name="description" rows="3" maxlength="1000" placeholder="\u041E \u0447\u0451\u043C \u044D\u0442\u043E\u0442 \u043A\u0430\u043D\u0430\u043B"></textarea><label for="rimChannelCreateUsername">\u041F\u0443\u0431\u043B\u0438\u0447\u043D\u044B\u0439 \u0430\u0434\u0440\u0435\u0441 <span>(\u043D\u0435\u043E\u0431\u044F\u0437\u0430\u0442\u0435\u043B\u044C\u043D\u043E)</span></label><div class="rim-tweb-create-handle"><span>@</span><input class="field" id="rimChannelCreateUsername" name="username" maxlength="32" autocomplete="off" spellcheck="false" placeholder="rim_news"></div><fieldset class="rim-tweb-create-privacy"><legend>\u0422\u0438\u043F \u043A\u0430\u043D\u0430\u043B\u0430</legend><label><input type="radio" name="visibility" value="public" checked> \u041F\u0443\u0431\u043B\u0438\u0447\u043D\u044B\u0439 \u2014 \u043C\u043E\u0436\u043D\u043E \u043D\u0430\u0439\u0442\u0438 \u0432 \u043A\u0430\u0442\u0430\u043B\u043E\u0433\u0435</label><label><input type="radio" name="visibility" value="private"> \u0427\u0430\u0441\u0442\u043D\u044B\u0439 \u2014 \u0434\u043E\u0441\u0442\u0443\u043F \u043F\u043E \u043F\u0440\u0438\u0433\u043B\u0430\u0448\u0435\u043D\u0438\u044E</label></fieldset><label class="rim-tweb-create-e2e"><input type="checkbox" name="secret"> \u0421\u043A\u0432\u043E\u0437\u043D\u043E\u0435 \u0448\u0438\u0444\u0440\u043E\u0432\u0430\u043D\u0438\u0435 (E2E)</label><p class="rim-tweb-create-hint">\u0414\u043B\u044F E2E-\u043A\u0430\u043D\u0430\u043B\u0430 \u0434\u043E\u0441\u0442\u0443\u043F \u0434\u043E\u043B\u0436\u0435\u043D \u0431\u044B\u0442\u044C \u0447\u0430\u0441\u0442\u043D\u044B\u043C. \u0412\u043E\u0437\u043C\u043E\u0436\u043D\u043E\u0441\u0442\u0438 \u043F\u0443\u0431\u043B\u0438\u043A\u0430\u0446\u0438\u0438 \u043E\u043F\u0440\u0435\u0434\u0435\u043B\u044F\u044E\u0442\u0441\u044F \u0437\u0430\u0449\u0438\u0442\u043D\u044B\u043C\u0438 \u043F\u0440\u0430\u0432\u0438\u043B\u0430\u043C\u0438 \u0420\u0418\u041C\u0430.</p><p class="rim-tweb-create-error" data-rim-create-error role="alert" hidden></p><footer><button class="action-btn" type="button" data-rim-create-cancel>\u041E\u0442\u043C\u0435\u043D\u0430</button><button class="primary-btn" type="submit" data-rim-create-submit>\u0421\u043E\u0437\u0434\u0430\u0442\u044C \u043A\u0430\u043D\u0430\u043B</button></footer></form></section>';
function renderChannelCreateForm() {
  return FORM_HTML;
}
class ChannelCreateController {
  previewUrl = null;
  commands;
  document;
  window;
  notify;
  constructor({ commands, documentRef = globalThis.document, windowRef = globalThis.window, notify = () => {
  } }) {
    this.commands = commands;
    this.document = documentRef;
    this.window = windowRef;
    this.notify = notify;
  }
  mount() {
    const section = this.document.getElementById("channelsSection");
    if (!section) return false;
    let button = this.document.getElementById("rimOpenCreateChannel");
    if (!button) {
      button = this.document.createElement("button");
      button.id = "rimOpenCreateChannel";
      button.type = "button";
      button.className = "primary-btn rim-tweb-create-entry";
      button.textContent = "\uFF0B \u0421\u043E\u0437\u0434\u0430\u0442\u044C \u043A\u0430\u043D\u0430\u043B";
      button.setAttribute("aria-haspopup", "dialog");
      section.insertBefore(button, section.querySelector("#channelList"));
    }
    button.addEventListener("click", this.open);
    return true;
  }
  dispose() {
    this.document.getElementById("rimOpenCreateChannel")?.removeEventListener("click", this.open);
    this.revokePreview();
  }
  open = () => {
    this.revokePreview();
    this.window.showModal?.(renderChannelCreateForm());
    const form = this.document.getElementById(FORM_ID);
    if (!form) return;
    form.addEventListener("submit", this.submit);
    const title = form.querySelector('[name="title"]');
    title?.addEventListener("input", () => {
      const counter = form.querySelector("[data-rim-create-title-count]");
      if (counter) counter.textContent = title.value.length + " / 80";
    });
    const avatar = form.querySelector('[name="avatar"]');
    avatar?.addEventListener("change", () => this.previewAvatar(avatar.files?.[0] || null));
    const secret = form.querySelector('[name="secret"]');
    secret?.addEventListener("change", () => {
      const privateOption = form.querySelector('[name="visibility"][value="private"]');
      const publicOption = form.querySelector('[name="visibility"][value="public"]');
      if (secret?.checked && privateOption && publicOption) {
        privateOption.checked = true;
        publicOption.disabled = true;
      } else if (publicOption) publicOption.disabled = false;
    });
    form.querySelector("[data-rim-create-cancel]")?.addEventListener("click", () => {
      this.window.closeModal?.();
      this.revokePreview();
    });
    title?.focus();
  };
  previewAvatar(file) {
    this.revokePreview();
    if (!file) return;
    if (!["image/jpeg", "image/png", "image/webp", "image/gif"].includes(file.type) || file.size > 3 * 1024 * 1024) {
      this.showError("\u0412\u044B\u0431\u0435\u0440\u0438\u0442\u0435 JPG, PNG, WebP \u0438\u043B\u0438 GIF \u0440\u0430\u0437\u043C\u0435\u0440\u043E\u043C \u043D\u0435 \u0431\u043E\u043B\u0435\u0435 3 \u041C\u0411.");
      return;
    }
    this.previewUrl = URL.createObjectURL(file);
    const preview = this.document.querySelector("[data-rim-create-avatar-preview]");
    if (preview) preview.innerHTML = '<img src="' + escapeHtml(this.previewUrl) + '" alt="\u041F\u0440\u0435\u0434\u043F\u0440\u043E\u0441\u043C\u043E\u0442\u0440 \u0430\u0432\u0430\u0442\u0430\u0440\u0430">';
  }
  revokePreview() {
    if (this.previewUrl) URL.revokeObjectURL(this.previewUrl);
    this.previewUrl = null;
  }
  showError(message) {
    const error = this.document.querySelector("[data-rim-create-error]");
    if (error) {
      error.textContent = message;
      error.hidden = false;
    } else this.notify(message);
  }
  validate(input) {
    if (input.title.length < 2 || input.title.length > 80) return "\u041D\u0430\u0437\u0432\u0430\u043D\u0438\u0435 \u0434\u043E\u043B\u0436\u043D\u043E \u0441\u043E\u0434\u0435\u0440\u0436\u0430\u0442\u044C \u043E\u0442 2 \u0434\u043E 80 \u0441\u0438\u043C\u0432\u043E\u043B\u043E\u0432.";
    if (input.description.length > 1e3) return "\u041E\u043F\u0438\u0441\u0430\u043D\u0438\u0435 \u043D\u0435 \u0434\u043E\u043B\u0436\u043D\u043E \u043F\u0440\u0435\u0432\u044B\u0448\u0430\u0442\u044C 1000 \u0441\u0438\u043C\u0432\u043E\u043B\u043E\u0432.";
    if (input.username && !/^[a-z0-9_]{3,32}$/.test(input.username)) return "\u041F\u0443\u0431\u043B\u0438\u0447\u043D\u044B\u0439 \u0430\u0434\u0440\u0435\u0441: 3\u201332 \u0441\u0438\u043C\u0432\u043E\u043B\u0430, \u043B\u0430\u0442\u0438\u043D\u0438\u0446\u0430, \u0446\u0438\u0444\u0440\u044B \u0438 _.";
    if (input.avatarFile && (!["image/jpeg", "image/png", "image/webp", "image/gif"].includes(input.avatarFile.type) || input.avatarFile.size > 3 * 1024 * 1024)) return "\u0424\u043E\u0440\u043C\u0430\u0442 \u0430\u0432\u0430\u0442\u0430\u0440\u0430 \u043D\u0435 \u043F\u043E\u0434\u0434\u0435\u0440\u0436\u0438\u0432\u0430\u0435\u0442\u0441\u044F \u0438\u043B\u0438 \u0444\u0430\u0439\u043B \u043F\u0440\u0435\u0432\u044B\u0448\u0430\u0435\u0442 3 \u041C\u0411.";
    return null;
  }
  submit = async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const title = String(data.get("title") || "").trim().replace(/\s+/g, " ");
    const description = String(data.get("description") || "").trim();
    const username = String(data.get("username") || "").trim().replace(/^@+/, "").toLowerCase();
    const isSecret = data.get("secret") === "on";
    const isPublic = !isSecret && data.get("visibility") !== "private";
    const selected = data.get("avatar");
    const avatarFile = selected instanceof File && selected.size ? selected : null;
    const invalid = this.validate({ title, description, username, avatarFile });
    if (invalid) {
      this.showError(invalid);
      return;
    }
    const button = form.querySelector("[data-rim-create-submit]");
    if (button?.disabled) return;
    if (button) {
      button.disabled = true;
      button.textContent = "\u0421\u043E\u0437\u0434\u0430\u0451\u043C\u2026";
    }
    try {
      const result = await this.commands.create({ title, description, username: username || null, isPublic, isSecret, avatarFile });
      if (!result?.ok) throw result?.error || new Error("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u0441\u043E\u0437\u0434\u0430\u0442\u044C \u043A\u0430\u043D\u0430\u043B.");
      this.revokePreview();
    } catch (cause) {
      this.showError(cause instanceof Error ? cause.message : "\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u0441\u043E\u0437\u0434\u0430\u0442\u044C \u043A\u0430\u043D\u0430\u043B.");
      if (button) {
        button.disabled = false;
        button.textContent = "\u0421\u043E\u0437\u0434\u0430\u0442\u044C \u043A\u0430\u043D\u0430\u043B";
      }
    }
  };
}
export {
  ChannelCreateController,
  renderChannelCreateForm
};
