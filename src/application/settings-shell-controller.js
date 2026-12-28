import { escapeHtml } from "../core/html.js";
class SettingsShellController {
  document;
  window;
  getTheme;
  getLanguage;
  getPrivacy;
  showModal;
  logger;
  openSequence = 0;
  constructor({
    documentRef = globalThis.document,
    windowRef = globalThis.window,
    getTheme = () => "imperial",
    getLanguage = () => "ru",
    getPrivacy = () => ({ showOnline: true, allowForward: true, showRead: true }),
    showModal = null,
    logger = null
  } = {}) {
    this.document = documentRef || windowRef?.document || globalThis.document;
    this.window = windowRef;
    this.getTheme = getTheme;
    this.getLanguage = getLanguage;
    this.getPrivacy = getPrivacy;
    this.showModal = showModal || ((html) => this.window?.showModal?.(html));
    this.logger = logger;
  }
  #esc(value) {
    return escapeHtml(value);
  }
  #selected(current, value) {
    return String(current) === String(value) ? "selected" : "";
  }
  open() {
    const theme = this.getTheme?.() || "imperial";
    const language = this.getLanguage?.() || "ru";
    const privacy = this.getPrivacy?.() || {};
    const showOnline = privacy.showOnline !== false;
    const allowForward = privacy.allowForward !== false;
    const showRead = privacy.showRead !== false;
    const blurLastMessagePreviews = privacy.blurLastMessagePreviews === true;
    const zladenSettingsEntry = this.window?.isImperator?.() === true ? '<button class="rim-settings-link" type="button" data-rim-settings-action="zladen-profile"><span><b>\u041F\u0440\u043E\u0444\u0438\u043B\u044C \u0417\u043B\u044B\u0434\u0438</b><small>\u0418\u043C\u044F, username \u0438 \u0444\u043E\u0442\u043E\u0433\u0440\u0430\u0444\u0438\u044F \u0441\u0438\u0441\u0442\u0435\u043C\u043D\u043E\u0433\u043E \u0431\u043E\u0442\u0430</small></span><span class="rim-settings-chevron">\u203A</span></button>' : "";
    const themeOptions = [
      ["imperial", "\u0418\u043C\u043F\u0435\u0440\u0441\u043A\u0430\u044F"],
      ["dark", "\u0422\u0451\u043C\u043D\u0430\u044F"],
      ["light", "\u0421\u0432\u0435\u0442\u043B\u0430\u044F"],
      ["halloween", "\u0425\u044D\u043B\u043B\u043E\u0443\u0438\u043D\u0441\u043A\u0430\u044F \u{1F383}"],
      ["halloween-imperial", "\u269C \u0425\u044D\u043B\u043B\u043E\u0443\u0438\u043D\u0441\u043A\u0430\u044F \u0438\u043C\u043F\u0435\u0440\u0441\u043A\u0430\u044F"],
      ["new-year", "\u{1F384} \u041D\u043E\u0432\u044B\u0439 \u0433\u043E\u0434 \xB7 \u0441\u043D\u0435\u0433 \u0438 \u043E\u0433\u043D\u0438"]
    ].map(([value, label]) => `<option value="${value}" ${this.#selected(theme, value)}>${label}</option>`).join("");
    const languageOptions = [
      ["ru", "\u0420\u0443\u0441\u0441\u043A\u0438\u0439"],
      ["be", "\u0411\u0435\u043B\u0430\u0440\u0443\u0441\u043A\u0430\u044F"],
      ["pl", "Polski"],
      ["fi", "Suomi"],
      ["en", "English"]
    ].map(([value, label]) => `<option value="${value}" ${this.#selected(language, value)}>${label}</option>`).join("") + '<option value="zh" disabled>\u4E2D\u6587 \u2014 \u0432 \u0440\u0430\u0437\u0440\u0430\u0431\u043E\u0442\u043A\u0435</option>';
    const html = `
      <div class="rim-settings-shell">
        <header class="rim-settings-header"><div><span class="rim-settings-eyebrow">\u041F\u0415\u0420\u0421\u041E\u041D\u0410\u041B\u042C\u041D\u041E\u0415 \u041F\u0420\u041E\u0421\u0422\u0420\u0410\u041D\u0421\u0422\u0412\u041E</span><h2 class="modal-title">\u041D\u0430\u0441\u0442\u0440\u043E\u0439\u043A\u0438</h2><p>\u0423\u043F\u0440\u0430\u0432\u043B\u044F\u0439\u0442\u0435 \u043E\u0444\u043E\u0440\u043C\u043B\u0435\u043D\u0438\u0435\u043C, \u043A\u043E\u043D\u0444\u0438\u0434\u0435\u043D\u0446\u0438\u0430\u043B\u044C\u043D\u043E\u0441\u0442\u044C\u044E \u0438 \u0437\u0430\u0449\u0438\u0442\u043E\u0439 \u0430\u043A\u043A\u0430\u0443\u043D\u0442\u0430.</p></div><span class="rim-settings-emblem" aria-hidden="true">\u269C</span></header>
        <button class="rim-settings-profile" type="button" data-rim-settings-action="profile"><span class="rim-settings-profile-icon">\u25C9</span><span><b>\u041C\u043E\u0439 \u043F\u0440\u043E\u0444\u0438\u043B\u044C</b><small>\u041B\u0438\u0447\u043D\u044B\u0435 \u0434\u0430\u043D\u043D\u044B\u0435 \u0438 \u043F\u0443\u0431\u043B\u0438\u0447\u043D\u0430\u044F \u0438\u043D\u0444\u043E\u0440\u043C\u0430\u0446\u0438\u044F</small></span><span class="rim-settings-chevron">\u203A</span></button>
        <section class="rim-settings-card"><div class="rim-settings-card-title"><span class="rim-settings-icon">\u25D0</span><span><b>\u0412\u043D\u0435\u0448\u043D\u0438\u0439 \u0432\u0438\u0434</b><small>\u041E\u0444\u043E\u0440\u043C\u043B\u0435\u043D\u0438\u0435 \u043F\u0440\u0438\u043B\u043E\u0436\u0435\u043D\u0438\u044F \u0438 \u044F\u0437\u044B\u043A</small></span></div><div class="rim-settings-control"><label for="themeSelect">\u0422\u0435\u043C\u0430 \u043E\u0444\u043E\u0440\u043C\u043B\u0435\u043D\u0438\u044F</label><select id="themeSelect">${themeOptions}</select></div><div class="rim-settings-control"><label for="languageSelect">\u042F\u0437\u044B\u043A \u0438\u043D\u0442\u0435\u0440\u0444\u0435\u0439\u0441\u0430</label><select id="languageSelect">${languageOptions}</select></div></section>
        <section class="rim-settings-card"><div class="rim-settings-card-title"><span class="rim-settings-icon">\u25C9</span><span><b>\u041A\u043E\u043D\u0444\u0438\u0434\u0435\u043D\u0446\u0438\u0430\u043B\u044C\u043D\u043E\u0441\u0442\u044C</b><small>\u0427\u0442\u043E \u0432\u0438\u0434\u044F\u0442 \u0434\u0440\u0443\u0433\u0438\u0435 \u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u0438</small></span></div>
          <label class="rim-settings-toggle"><span><b>\u0412\u0440\u0435\u043C\u044F \u043F\u043E\u0441\u043B\u0435\u0434\u043D\u0435\u0439 \u0430\u043A\u0442\u0438\u0432\u043D\u043E\u0441\u0442\u0438</b><small>\u041F\u043E\u043A\u0430\u0437\u044B\u0432\u0430\u0442\u044C, \u043A\u043E\u0433\u0434\u0430 \u0432\u044B \u0431\u044B\u043B\u0438 \u0432 \u0441\u0435\u0442\u0438.</small></span><input class="rim-switch" type="checkbox" id="rimOnline" ${showOnline ? "checked" : ""}></label>
          <label class="rim-settings-toggle"><span><b>\u041F\u0435\u0440\u0435\u0441\u044B\u043B\u043A\u0430 \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0439</b><small>\u0420\u0430\u0437\u0440\u0435\u0448\u0438\u0442\u044C \u0434\u0440\u0443\u0433\u0438\u043C \u043F\u0435\u0440\u0435\u0441\u044B\u043B\u0430\u0442\u044C \u0432\u0430\u0448\u0438 \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u044F.</small></span><input class="rim-switch" type="checkbox" id="rimForward" ${allowForward ? "checked" : ""}></label>
          <label class="rim-settings-toggle"><span><b>\u041E\u0442\u043C\u0435\u0442\u043A\u0438 \u043E \u043F\u0440\u043E\u0447\u0442\u0435\u043D\u0438\u0438</b><small>\u041F\u043E\u043A\u0430\u0437\u044B\u0432\u0430\u0442\u044C \u043E\u0442\u043F\u0440\u0430\u0432\u0438\u0442\u0435\u043B\u044F\u043C \u0441\u0442\u0430\u0442\u0443\u0441 \u043F\u0440\u043E\u0447\u0442\u0435\u043D\u0438\u044F.</small></span><input class="rim-switch" type="checkbox" id="rimRead" ${showRead ? "checked" : ""}></label>
          <label class="rim-settings-toggle"><span><b>\u0420\u0430\u0437\u043C\u044B\u0432\u0430\u0442\u044C \u043F\u0440\u0435\u0432\u044C\u044E \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0439</b><small>\u0421\u043A\u0440\u044B\u0432\u0430\u0442\u044C \u0442\u0435\u043A\u0441\u0442 \u043F\u043E\u0441\u043B\u0435\u0434\u043D\u0438\u0445 \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0439 \u0432 \u0441\u043F\u0438\u0441\u043A\u0435 \u0447\u0430\u0442\u043E\u0432 \u043C\u044F\u0433\u043A\u0438\u043C \u0440\u0430\u0437\u043C\u044B\u0442\u0438\u0435\u043C.</small></span><input class="rim-switch" type="checkbox" id="rimBlurPreviews" ${blurLastMessagePreviews ? "checked" : ""}></label>
          <button class="primary-btn rim-settings-save" type="button" data-rim-settings-action="save-privacy">\u0421\u043E\u0445\u0440\u0430\u043D\u0438\u0442\u044C \u043D\u0430\u0441\u0442\u0440\u043E\u0439\u043A\u0438 \u043F\u0440\u0438\u0432\u0430\u0442\u043D\u043E\u0441\u0442\u0438</button></section>
        <section class="rim-settings-card"><div class="rim-settings-card-title"><span class="rim-settings-icon">\u2B21</span><span><b>\u0411\u0435\u0437\u043E\u043F\u0430\u0441\u043D\u043E\u0441\u0442\u044C \u0430\u043A\u043A\u0430\u0443\u043D\u0442\u0430</b><small>\u0412\u043E\u0441\u0441\u0442\u0430\u043D\u043E\u0432\u043B\u0435\u043D\u0438\u0435, \u0443\u0441\u0442\u0440\u043E\u0439\u0441\u0442\u0432\u0430 \u0438 \u0437\u0430\u0449\u0438\u0442\u0430 \u0432\u0445\u043E\u0434\u0430</small></span></div>
          <div class="rim-recovery-explainer"><b>\u0421\u0435\u043A\u0440\u0435\u0442\u043D\u0430\u044F \u0444\u0440\u0430\u0437\u0430 RIM \u2014 \u0440\u0435\u0437\u0435\u0440\u0432\u043D\u044B\u0439 \u043A\u043B\u044E\u0447 \u0432\u0430\u0448\u0435\u0433\u043E \u0430\u043A\u043A\u0430\u0443\u043D\u0442\u0430.</b><p>\u041E\u043D\u0430 \u0441\u043E\u0441\u0442\u043E\u0438\u0442 \u0438\u0437 24 \u0441\u043B\u043E\u0432 \u0432 \u0441\u0442\u0440\u043E\u0433\u043E \u0437\u0430\u0434\u0430\u043D\u043D\u043E\u043C \u043F\u043E\u0440\u044F\u0434\u043A\u0435. \u0418\u0441\u043F\u043E\u043B\u044C\u0437\u0443\u0439\u0442\u0435 \u0435\u0451, \u0435\u0441\u043B\u0438 \u043F\u043E\u0442\u0435\u0440\u044F\u043B\u0438 \u0434\u043E\u0441\u0442\u0443\u043F \u043A \u043E\u0441\u043D\u043E\u0432\u043D\u043E\u043C\u0443 \u0441\u043F\u043E\u0441\u043E\u0431\u0443 \u0432\u0445\u043E\u0434\u0430. \u041F\u0440\u0438 \u0432\u043E\u0441\u0441\u0442\u0430\u043D\u043E\u0432\u043B\u0435\u043D\u0438\u0438 RIM \u043F\u0440\u043E\u0432\u0435\u0440\u044F\u0435\u0442 \u0444\u0440\u0430\u0437\u0443, \u0432\u044B\u0434\u0430\u0451\u0442 \u043D\u043E\u0432\u0443\u044E \u0441\u0435\u0441\u0441\u0438\u044E \u0438 \u043F\u043E\u043C\u0435\u0447\u0430\u0435\u0442 \u0444\u0440\u0430\u0437\u0443 \u0438\u0441\u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u043D\u043D\u043E\u0439 \u2014 \u043F\u043E\u0441\u043B\u0435 \u044D\u0442\u043E\u0433\u043E \u0435\u0451 \u043D\u0443\u0436\u043D\u043E \u0437\u0430\u043C\u0435\u043D\u0438\u0442\u044C.</p><p><b>\u041A\u0430\u043A \u0445\u0440\u0430\u043D\u0438\u0442\u044C:</b> \u0437\u0430\u043F\u0438\u0448\u0438\u0442\u0435 \u043D\u0430 \u0431\u0443\u043C\u0430\u0433\u0435; \u0445\u0440\u0430\u043D\u0438\u0442\u0435 \u0432 \u0437\u0430\u043A\u0440\u044B\u0442\u043E\u043C \u043C\u0435\u0441\u0442\u0435; \u043F\u0440\u0438 \u043D\u0435\u043E\u0431\u0445\u043E\u0434\u0438\u043C\u043E\u0441\u0442\u0438 \u0434\u0435\u0440\u0436\u0438\u0442\u0435 \u0432\u0442\u043E\u0440\u0443\u044E \u043A\u043E\u043F\u0438\u044E \u043E\u0442\u0434\u0435\u043B\u044C\u043D\u043E. \u041C\u043E\u0436\u043D\u043E \u0438\u0441\u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u044C \u043D\u0430\u0434\u0451\u0436\u043D\u044B\u0439 \u043C\u0435\u043D\u0435\u0434\u0436\u0435\u0440 \u043F\u0430\u0440\u043E\u043B\u0435\u0439. \u041D\u0435 \u043E\u0442\u043F\u0440\u0430\u0432\u043B\u044F\u0439\u0442\u0435 \u0441\u043B\u043E\u0432\u0430 \u0434\u0440\u0443\u0433\u0438\u043C \u043B\u044E\u0434\u044F\u043C, \u043D\u0435 \u043F\u0443\u0431\u043B\u0438\u043A\u0443\u0439\u0442\u0435 \u0438\u0445, \u043D\u0435 \u0432\u0441\u0442\u0430\u0432\u043B\u044F\u0439\u0442\u0435 \u0432 \u0441\u0442\u043E\u0440\u043E\u043D\u043D\u0438\u0435 \u0441\u0430\u0439\u0442\u044B \u0438 \u043D\u0435 \u0441\u043E\u0445\u0440\u0430\u043D\u044F\u0439\u0442\u0435 \u0432 \u043E\u0431\u044B\u0447\u043D\u044B\u0445 \u0437\u0430\u043C\u0435\u0442\u043A\u0430\u0445 \u0438\u043B\u0438 \u0441\u043A\u0440\u0438\u043D\u0448\u043E\u0442\u0430\u0445.</p><p><b>\u0415\u0441\u043B\u0438 \u0444\u0440\u0430\u0437\u0430 \u043F\u043E\u0442\u0435\u0440\u044F\u043D\u0430:</b> RIM \u043D\u0435 \u043C\u043E\u0436\u0435\u0442 \u0432\u043E\u0441\u0441\u0442\u0430\u043D\u043E\u0432\u0438\u0442\u044C \u0435\u0451 \u0438\u043B\u0438 \u043F\u043E\u043A\u0430\u0437\u0430\u0442\u044C \u043F\u043E\u0432\u0442\u043E\u0440\u043D\u043E. \u0415\u0441\u043B\u0438 \u0432\u044B \u0432\u0441\u0451 \u0435\u0449\u0451 \u0432\u043E\u0448\u043B\u0438 \u0432 \u0430\u043A\u043A\u0430\u0443\u043D\u0442, \u0441\u043E\u0437\u0434\u0430\u0439\u0442\u0435 \u043D\u043E\u0432\u0443\u044E \u0444\u0440\u0430\u0437\u0443 \u0437\u0434\u0435\u0441\u044C. \u0412\u044B\u043F\u0443\u0441\u043A \u043D\u043E\u0432\u043E\u0439 \u0444\u0440\u0430\u0437\u044B \u0430\u043D\u043D\u0443\u043B\u0438\u0440\u0443\u0435\u0442 \u0441\u0442\u0430\u0440\u0443\u044E.</p><p><b>\u0413\u0440\u0430\u043D\u0438\u0446\u044B \u0437\u0430\u0449\u0438\u0442\u044B:</b> \u0444\u0440\u0430\u0437\u0430 \u043F\u043E\u043C\u043E\u0433\u0430\u0435\u0442 \u043F\u043E\u0434\u0442\u0432\u0435\u0440\u0434\u0438\u0442\u044C \u043F\u0440\u0430\u0432\u043E \u043D\u0430 \u0432\u043E\u0441\u0441\u0442\u0430\u043D\u043E\u0432\u043B\u0435\u043D\u0438\u0435 \u0430\u043A\u043A\u0430\u0443\u043D\u0442\u0430, \u043D\u043E \u043D\u0435 \u0448\u0438\u0444\u0440\u0443\u0435\u0442 \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u044F \u0438 \u043D\u0435 \u0441\u043A\u0440\u044B\u0432\u0430\u0435\u0442 IP-\u0430\u0434\u0440\u0435\u0441 \u0438\u043B\u0438 \u0434\u0440\u0443\u0433\u0438\u0435 \u0441\u0435\u0442\u0435\u0432\u044B\u0435 \u043C\u0435\u0442\u0430\u0434\u0430\u043D\u043D\u044B\u0435. \u0410\u0434\u043C\u0438\u043D\u0438\u0441\u0442\u0440\u0430\u0442\u043E\u0440\u044B RIM \u043D\u0435 \u0432\u0438\u0434\u044F\u0442 \u0441\u0430\u043C\u0438 \u0441\u043B\u043E\u0432\u0430.</p></div>
          <div class="rim-settings-actions"><button type="button" data-rim-settings-action="recovery-phrase"><b>\u0421\u043E\u0437\u0434\u0430\u0442\u044C / \u0437\u0430\u043C\u0435\u043D\u0438\u0442\u044C \u0441\u0435\u043A\u0440\u0435\u0442\u043D\u0443\u044E \u0444\u0440\u0430\u0437\u0443</b><small>24 \u0441\u043B\u043E\u0432\u0430 \u0434\u043B\u044F \u0432\u043E\u0441\u0441\u0442\u0430\u043D\u043E\u0432\u043B\u0435\u043D\u0438\u044F \u0430\u043A\u043A\u0430\u0443\u043D\u0442\u0430</small></button><button type="button" data-rim-settings-action="recovery-codes"><b>\u041E\u0434\u043D\u043E\u0440\u0430\u0437\u043E\u0432\u044B\u0435 \u043A\u043E\u0434\u044B \u0432\u043E\u0441\u0441\u0442\u0430\u043D\u043E\u0432\u043B\u0435\u043D\u0438\u044F</b><small>\u0421\u043E\u0437\u0434\u0430\u0442\u044C \u0438\u043B\u0438 \u0437\u0430\u043C\u0435\u043D\u0438\u0442\u044C 10 \u043A\u043E\u0434\u043E\u0432</small></button><button type="button" data-rim-settings-action="seed-only"><b>\u0421\u0442\u0440\u043E\u0433\u0438\u0439 \u0432\u0445\u043E\u0434 \u043F\u043E seed-\u0444\u0440\u0430\u0437\u0435</b><small>\u0414\u043E\u043F\u043E\u043B\u043D\u0438\u0442\u0435\u043B\u044C\u043D\u043E\u0435 \u043E\u0433\u0440\u0430\u043D\u0438\u0447\u0435\u043D\u0438\u0435 \u0441\u043F\u043E\u0441\u043E\u0431\u043E\u0432 \u0432\u0445\u043E\u0434\u0430</small></button><button type="button" data-rim-settings-action="device-lock"><b>\u041A\u043E\u0434-\u043F\u0430\u0440\u043E\u043B\u044C \u043F\u0440\u0438\u043B\u043E\u0436\u0435\u043D\u0438\u044F</b><small>\u041B\u043E\u043A\u0430\u043B\u044C\u043D\u0430\u044F \u0431\u043B\u043E\u043A\u0438\u0440\u043E\u0432\u043A\u0430 \u044D\u0442\u043E\u0433\u043E \u0443\u0441\u0442\u0440\u043E\u0439\u0441\u0442\u0432\u0430</small></button><button type="button" data-rim-settings-action="e2e-devices"><b>\u0417\u0430\u0449\u0438\u0449\u0451\u043D\u043D\u044B\u0435 E2E-\u0443\u0441\u0442\u0440\u043E\u0439\u0441\u0442\u0432\u0430</b><small>\u0423\u043F\u0440\u0430\u0432\u043B\u0435\u043D\u0438\u0435 \u0434\u043E\u0432\u0435\u0440\u0435\u043D\u043D\u044B\u043C\u0438 \u0443\u0441\u0442\u0440\u043E\u0439\u0441\u0442\u0432\u0430\u043C\u0438 Signal</small></button></div></section>
        <section class="rim-settings-card"><div class="rim-settings-card-title"><span class="rim-settings-icon">\u2197</span><span><b>\u041F\u043E\u0434\u043A\u043B\u044E\u0447\u0435\u043D\u0438\u044F \u0438 \u0438\u043D\u0442\u0435\u0433\u0440\u0430\u0446\u0438\u0438</b><small>\u0421\u0432\u044F\u0437\u0430\u043D\u043D\u044B\u0435 \u0441\u0435\u0440\u0432\u0438\u0441\u044B \u0438 \u0432\u043D\u0435\u0448\u043D\u0438\u0435 \u0438\u043D\u0441\u0442\u0440\u0443\u043C\u0435\u043D\u0442\u044B</small></span></div>
          <button class="rim-settings-link" type="button" data-rim-settings-action="telegram-bot"><span><b>Telegram</b><small>\u041F\u0440\u0438\u0432\u044F\u0437\u043A\u0430 \u0430\u043A\u043A\u0430\u0443\u043D\u0442\u0430, \u0431\u043E\u0442 \u0438 \u0443\u0432\u0435\u0434\u043E\u043C\u043B\u0435\u043D\u0438\u044F</small></span><span class="rim-settings-chevron">\u203A</span></button>
          <button class="rim-settings-link" type="button" data-rim-settings-action="mcp"><span><b>MCP-\u043F\u043E\u0434\u043A\u043B\u044E\u0447\u0435\u043D\u0438\u044F</b><small>\u0412\u043D\u0435\u0448\u043D\u0438\u0435 AI-\u043A\u043B\u0438\u0435\u043D\u0442\u044B \u0438 \u0440\u0430\u0437\u0440\u0435\u0448\u0435\u043D\u0438\u044F \u0434\u043E\u0441\u0442\u0443\u043F\u0430</small></span><span class="rim-settings-chevron">\u203A</span></button>
          <button class="rim-settings-link" type="button" data-rim-settings-action="notifications"><span><b>\u0423\u0432\u0435\u0434\u043E\u043C\u043B\u0435\u043D\u0438\u044F</b><small>\u041D\u0430\u0441\u0442\u0440\u043E\u0439\u043A\u0430 \u0441\u043F\u043E\u0441\u043E\u0431\u043E\u0432 \u043E\u043F\u043E\u0432\u0435\u0449\u0435\u043D\u0438\u044F</small></span><span class="rim-settings-chevron">\u203A</span></button>
          <button class="rim-settings-link" type="button" data-rim-settings-action="blocks"><span><b>\u0417\u0430\u0431\u043B\u043E\u043A\u0438\u0440\u043E\u0432\u0430\u043D\u043D\u044B\u0435 \u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u0438</b><small>\u041F\u0440\u043E\u0441\u043C\u043E\u0442\u0440 \u0438 \u0443\u043F\u0440\u0430\u0432\u043B\u0435\u043D\u0438\u0435 \u0431\u043B\u043E\u043A\u0438\u0440\u043E\u0432\u043A\u0430\u043C\u0438</small></span><span class="rim-settings-chevron">\u203A</span></button>
          ${zladenSettingsEntry}</section>
        <footer class="rim-settings-footer"><button class="primary-btn" type="button" data-rim-settings-action="done">\u0413\u043E\u0442\u043E\u0432\u043E</button></footer>
      </div>
    `;
    const sequence = ++this.openSequence;
    this.showModal(html);
    const modal = this.document?.querySelector?.("#modalRoot .modal");
    queueMicrotask(() => {
      if (sequence === this.openSequence) this.#bind(modal ?? null);
    });
  }
  #bind(modal) {
    if (!modal || modal.isConnected === false || !modal.querySelector?.(".rim-settings-shell")) return;
    const themeSelect = modal.querySelector("#themeSelect");
    themeSelect?.addEventListener?.("change", () => {
      const value = themeSelect.value;
      if (typeof this.window?.changeTheme === "function") this.window.changeTheme(value);
      else if (this.window) {
        try {
          this.window.currentTheme = value;
        } catch {
        }
        this.window.applyTheme?.();
      }
    });
    const languageSelect = modal.querySelector("#languageSelect");
    languageSelect?.addEventListener?.("change", () => {
      const value = languageSelect.value;
      if (typeof this.window?.changeLanguage === "function") this.window.changeLanguage(value);
      else if (this.window) {
        try {
          this.window.currentLanguage = value;
        } catch {
        }
      }
    });
    modal.querySelectorAll("[data-rim-settings-action]").forEach((node) => {
      node.addEventListener("click", (event) => {
        const action = node.getAttribute("data-rim-settings-action");
        if (!action) return;
        if (action === "done") {
          if (this.window) {
            try {
              delete this.window.__rimSettingsReturn;
            } catch {
              this.window.__rimSettingsReturn = null;
            }
          }
          this.window?.closeModal?.();
        } else {
          if (["profile", "blocks", "notifications", "recovery-codes", "recovery-phrase", "device-lock", "e2e-devices", "telegram-bot", "mcp", "seed-only", "zladen-profile"].includes(action)) {
            if (this.window) this.window.__rimSettingsReturn = () => this.open();
          }
          if (action === "profile") this.window?.openProfile?.();
          else if (action === "save-privacy") this.window?.rimSavePrivacy?.();
          else if (action === "blocks") this.window?.rimOpenBlocks?.();
          else if (action === "notifications") this.window?.openNotificationSettings?.();
          else if (action === "recovery-codes") this.window?.rimGenerateRecoveryCodes?.();
          else if (action === "recovery-phrase") this.window?.rimGenerateRecoveryPhrase?.();
          else if (action === "device-lock") this.window?.rimOpenDeviceLockSettings?.();
          else if (action === "e2e-devices") this.window?.rimOpenE2EDeviceLinkSettings?.();
          else if (action === "telegram-bot") this.window?.rimOpenTelegramBotSettings?.();
          else if (action === "mcp") this.window?.rimOpenMCPSettings?.();
          else if (action === "seed-only") this.window?.rimOpenSeedOnlySettings?.();
          else if (action === "zladen-profile") this.window?.rimOpenZladenSettings?.();
        }
        event.preventDefault?.();
      });
    });
  }
}
export {
  SettingsShellController
};
