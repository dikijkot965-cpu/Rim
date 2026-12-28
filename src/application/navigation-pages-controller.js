import { escapeHtml, escapeAttr } from "../core/html.js";
class NavigationPagesController {
  window;
  document;
  openPage;
  setNavActive;
  constructor({
    openPage = null,
    setNavActive = null,
    windowRef = globalThis.window,
    documentRef = globalThis.document
  } = {}) {
    this.window = windowRef;
    this.document = documentRef || windowRef?.document || globalThis.document;
    this.openPage = openPage;
    this.setNavActive = setNavActive || ((id) => this.window?.setNavActive?.(id));
  }
  #setCurrentTab(activeId) {
    for (const id of ["tabChats", "tabChannels", "tabMusic", "tabMoreFull", "tabToolsFull"]) {
      const tab = this.document?.getElementById?.(id);
      if (id === activeId) tab?.setAttribute?.("aria-current", "page");
      else tab?.removeAttribute?.("aria-current");
    }
  }
  #ensureSection(id, title) {
    const doc = this.document;
    if (!doc?.getElementById) return null;
    let section = doc.getElementById(id);
    if (section) return section;
    const sidebar = doc.getElementById("sidebar") || doc.querySelector?.(".sidebar");
    if (!sidebar) return null;
    section = doc.createElement("div");
    section.id = id;
    section.className = "page-content hidden";
    section.innerHTML = `<div class="rim-section-head"><h2 class="rim-section-title">${escapeHtml(title)}</h2></div><div class="rim-section-body"></div>`;
    sidebar.appendChild(section);
    return section;
  }
  #showOnly(sectionId) {
    const doc = this.document;
    if (!doc || typeof doc.getElementById !== "function") return;
    ["chatsSection", "feedSection", "channelsSection", "musicSection", "moreSection", "toolsSection"].forEach((id) => {
      const el = doc.getElementById(id);
      if (!el) return;
      const on = id === sectionId;
      el.classList.toggle("hidden", !on);
      if (id === "chatsSection") {
        el.style.display = on ? "flex" : "none";
      } else if (id === "moreSection" || id === "toolsSection") {
        el.style.display = on ? "flex" : "none";
      } else {
        el.style.display = on ? "" : "none";
      }
    });
    try {
      doc.getElementById("chatWindow")?.classList.remove("open", "mobile-active");
      doc.getElementById("app")?.classList.remove("rim-chat-focus");
    } catch {
    }
  }
  #gridHtml(items) {
    return `<div class="rim-page-grid">${items.map(
      (it) => it.disabled ? `<div class="rim-page-tile rim-page-tile-disabled" aria-disabled="true"><b>${escapeHtml(it.title)}</b><small>${escapeHtml(it.sub)}</small></div>` : `<button class="rim-page-tile" type="button" data-rim-nav="${escapeAttr(it.action)}"><b>${escapeHtml(it.title)}</b><small>${escapeHtml(it.sub)}</small></button>`
    ).join("")}</div>`;
  }
  #paintGrid(container, items) {
    if (!container) return;
    container.innerHTML = `<div class="rim-page-grid">${items.map(
      (it) => it.disabled ? `<div class="rim-page-tile rim-page-tile-disabled" aria-disabled="true"><b>${escapeHtml(it.title)}</b><small>${escapeHtml(it.sub)}</small></div>` : `<button class="rim-page-tile" type="button" data-rim-nav="${escapeAttr(it.action)}"><b>${escapeHtml(it.title)}</b><small>${escapeHtml(it.sub)}</small></button>`
    ).join("")}</div>`;
    container.querySelectorAll("button[data-rim-nav]").forEach((node) => {
      node.addEventListener("click", () => {
        const action = node.getAttribute("data-rim-nav");
        if (!action) return;
        const candidate = this.window?.[action];
        const fn = typeof candidate === "function" ? candidate : null;
        if (typeof fn === "function") {
          try {
            fn.call(this.window);
          } catch (e) {
            console.warn("[RIM nav]", action, e);
          }
        } else {
          console.warn("[RIM nav] missing", action);
        }
      });
    });
  }
  openMore() {
    this.setNavActive?.("more");
    this.#setCurrentTab("tabMoreFull");
    try {
      const doc = this.document;
      ["tabChats", "tabChannels", "tabMusic", "tabToolsFull"].forEach((id) => doc?.getElementById?.(id)?.classList.remove("selected"));
      doc?.getElementById?.("tabMoreFull")?.classList.add("selected");
    } catch {
    }
    const section = this.#ensureSection("moreSection", "\u0415\u0449\u0451");
    this.#showOnly("moreSection");
    if (!section) {
      const html = this.#gridHtml([
        { action: "rimOpenCommunityCreate", title: "\uFF0B \u0421\u043E\u0437\u0434\u0430\u0442\u044C \u0433\u0440\u0443\u043F\u043F\u0443 \u0438\u043B\u0438 \u043A\u0430\u043D\u0430\u043B", sub: "\u041F\u0443\u0431\u043B\u0438\u0447\u043D\u044B\u0439, \u0447\u0430\u0441\u0442\u043D\u044B\u0439 \u0438\u043B\u0438 \u0441\u0435\u043A\u0440\u0435\u0442\u043D\u044B\u0439 E2E" },
        { action: "rimOpenZladenChat", title: "\u2726 \u0417\u043B\u044B\u0434\u044F", sub: "\u041B\u0438\u0447\u043D\u044B\u0439 \u0447\u0430\u0442 \u0441 @Zladen_bot" },
        { action: "rimOpenZladenGroupPicker", title: "\u2667 \u0414\u043E\u0431\u0430\u0432\u0438\u0442\u044C \u0417\u043B\u044B\u0434\u044E \u0432 \u0433\u0440\u0443\u043F\u043F\u0443", sub: "\u041F\u043E\u0434\u043A\u043B\u044E\u0447\u0438\u0442\u044C \u043F\u043E\u043C\u043E\u0449\u043D\u0438\u043A\u0430 \u043A \u0433\u0440\u0443\u043F\u043F\u043E\u0432\u043E\u0439 \u0431\u0435\u0441\u0435\u0434\u0435" },
        { action: "openProfile", title: "\u{1F464} \u041F\u0440\u043E\u0444\u0438\u043B\u044C", sub: "\u041B\u0438\u0447\u043D\u044B\u0435 \u0434\u0430\u043D\u043D\u044B\u0435 \u0438 \u0430\u0432\u0430\u0442\u0430\u0440" },
        { action: "openSettings", title: "\u2699 \u041D\u0430\u0441\u0442\u0440\u043E\u0439\u043A\u0438", sub: "\u042F\u0437\u044B\u043A, \u0442\u0435\u043C\u0430 \u0438 \u043F\u0440\u0438\u0432\u0430\u0442\u043D\u043E\u0441\u0442\u044C" },
        { action: "openImperialCabinet", title: "\u269C \u0418\u043C\u043F\u0435\u0440\u0441\u043A\u0438\u0439 \u043A\u0430\u0431\u0438\u043D\u0435\u0442", sub: "\u0423\u0432\u0435\u0434\u043E\u043C\u043B\u0435\u043D\u0438\u044F \u0438 \u0441\u043B\u0443\u0436\u0435\u0431\u043D\u044B\u0435 \u0440\u0430\u0437\u0434\u0435\u043B\u044B" },
        { action: "rimCalls", title: "\u260E \u0417\u0432\u043E\u043D\u043A\u0438", sub: "\u0413\u043E\u043B\u043E\u0441\u043E\u0432\u044B\u0435 \u0438 \u0432\u0438\u0434\u0435\u043E\u0437\u0432\u043E\u043D\u043A\u0438" },
        { action: "rimSearch", title: "\u2315 \u041F\u043E\u0438\u0441\u043A", sub: "\u041F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u0438, \u043A\u0430\u043D\u0430\u043B\u044B \u0438 \u0441\u043E\u043E\u0431\u0449\u0435\u0441\u0442\u0432\u0430" },
        { action: "rimAdmin", title: "\u269C \u0418\u043C\u043F\u0435\u0440\u0430\u0442\u043E\u0440\u0441\u043A\u0430\u044F \u043F\u0430\u043D\u0435\u043B\u044C", sub: "\u0420\u0435\u043A\u043B\u0430\u043C\u0430 \u0438 \u0441\u0442\u0430\u0442\u0438\u0441\u0442\u0438\u043A\u0430" }
      ]);
      this.openPage?.("\u0415\u0449\u0451", html);
      return;
    }
    const body = section.querySelector(".rim-section-body") || section;
    this.#paintGrid(body, [
      { action: "rimOpenCommunityCreate", title: "\uFF0B \u0421\u043E\u0437\u0434\u0430\u0442\u044C \u0433\u0440\u0443\u043F\u043F\u0443 \u0438\u043B\u0438 \u043A\u0430\u043D\u0430\u043B", sub: "\u041F\u0443\u0431\u043B\u0438\u0447\u043D\u044B\u0439, \u0447\u0430\u0441\u0442\u043D\u044B\u0439 \u0438\u043B\u0438 \u0441\u0435\u043A\u0440\u0435\u0442\u043D\u044B\u0439 E2E" },
      { action: "rimOpenZladenChat", title: "\u2726 \u0417\u043B\u044B\u0434\u044F", sub: "\u041B\u0438\u0447\u043D\u044B\u0439 \u0447\u0430\u0442 \u0441 @Zladen_bot" },
      { action: "rimOpenZladenGroupPicker", title: "\u2667 \u0414\u043E\u0431\u0430\u0432\u0438\u0442\u044C \u0417\u043B\u044B\u0434\u044E \u0432 \u0433\u0440\u0443\u043F\u043F\u0443", sub: "\u041F\u043E\u0434\u043A\u043B\u044E\u0447\u0438\u0442\u044C \u043F\u043E\u043C\u043E\u0449\u043D\u0438\u043A\u0430 \u043A \u0433\u0440\u0443\u043F\u043F\u043E\u0432\u043E\u0439 \u0431\u0435\u0441\u0435\u0434\u0435" },
      { action: "openProfile", title: "\u{1F464} \u041F\u0440\u043E\u0444\u0438\u043B\u044C", sub: "\u041B\u0438\u0447\u043D\u044B\u0435 \u0434\u0430\u043D\u043D\u044B\u0435 \u0438 \u0430\u0432\u0430\u0442\u0430\u0440" },
      { action: "openSettings", title: "\u2699 \u041D\u0430\u0441\u0442\u0440\u043E\u0439\u043A\u0438", sub: "\u042F\u0437\u044B\u043A, \u0442\u0435\u043C\u0430 \u0438 \u043F\u0440\u0438\u0432\u0430\u0442\u043D\u043E\u0441\u0442\u044C" },
      { action: "openImperialCabinet", title: "\u269C \u0418\u043C\u043F\u0435\u0440\u0441\u043A\u0438\u0439 \u043A\u0430\u0431\u0438\u043D\u0435\u0442", sub: "\u0423\u0432\u0435\u0434\u043E\u043C\u043B\u0435\u043D\u0438\u044F \u0438 \u0441\u043B\u0443\u0436\u0435\u0431\u043D\u044B\u0435 \u0440\u0430\u0437\u0434\u0435\u043B\u044B" },
      { action: "rimCalls", title: "\u260E \u0417\u0432\u043E\u043D\u043A\u0438", sub: "\u0413\u043E\u043B\u043E\u0441\u043E\u0432\u044B\u0435 \u0438 \u0432\u0438\u0434\u0435\u043E\u0437\u0432\u043E\u043D\u043A\u0438" },
      { action: "rimSearch", title: "\u2315 \u041F\u043E\u0438\u0441\u043A", sub: "\u041F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u0438, \u043A\u0430\u043D\u0430\u043B\u044B \u0438 \u0441\u043E\u043E\u0431\u0449\u0435\u0441\u0442\u0432\u0430" },
      { action: "rimAdmin", title: "\u269C \u0418\u043C\u043F\u0435\u0440\u0430\u0442\u043E\u0440\u0441\u043A\u0430\u044F \u043F\u0430\u043D\u0435\u043B\u044C", sub: "\u0420\u0435\u043A\u043B\u0430\u043C\u0430 \u0438 \u0441\u0442\u0430\u0442\u0438\u0441\u0442\u0438\u043A\u0430" }
    ]);
  }
  openTools() {
    this.setNavActive?.("tools");
    this.#setCurrentTab("tabToolsFull");
    try {
      const doc = this.document;
      ["tabChats", "tabChannels", "tabMusic", "tabMoreFull"].forEach((id) => doc?.getElementById?.(id)?.classList.remove("selected"));
      doc?.getElementById?.("tabToolsFull")?.classList.add("selected");
    } catch {
    }
    const section = this.#ensureSection("toolsSection", "\u0418\u043D\u0441\u0442\u0440\u0443\u043C\u0435\u043D\u0442\u044B");
    this.#showOnly("toolsSection");
    const items = [
      { action: "rimOpenFinance", title: "\u0424\u0438\u043D\u0430\u043D\u0441\u044B", sub: "\u0421\u0447\u0435\u0442\u0430, \u043F\u0435\u0440\u0435\u0432\u043E\u0434\u044B, \u043F\u043E\u043F\u043E\u043B\u043D\u0435\u043D\u0438\u0435, \u0432\u044B\u0432\u043E\u0434 \u0438 \u0438\u0441\u0442\u043E\u0440\u0438\u044F \u043E\u043F\u0435\u0440\u0430\u0446\u0438\u0439" },
      { action: "rimOpenCurrencies", title: "\u0412\u0430\u043B\u044E\u0442\u044B", sub: "\u041A\u0430\u0442\u0430\u043B\u043E\u0433, \u0447\u0430\u0441\u0442\u043D\u044B\u0435 \u0432\u0430\u043B\u044E\u0442\u044B \u0438 \u044D\u043C\u0438\u0441\u0441\u0438\u044F" },
      { action: "rimOpenExchanges", title: "\u0411\u0438\u0440\u0436\u0438", sub: "\u0412\u0430\u043B\u044E\u0442\u044B, \u0430\u0441\u0441\u0438\u0433\u043D\u0430\u0446\u0438\u0438, \u0438\u043C\u0435\u043D\u043D\u044B\u0435 \u0438\u043D\u0441\u0442\u0440\u0443\u043C\u0435\u043D\u0442\u044B \u0438 \u0442\u043E\u0440\u0433\u043E\u0432\u043B\u044F" },
      { action: "rimOpenMarket", title: "RIM \u041C\u0430\u0440\u043A\u0435\u0442", sub: "\u041A\u0430\u0442\u0430\u043B\u043E\u0433 \u0442\u043E\u0432\u0430\u0440\u043E\u0432, \u0437\u0430\u043A\u0430\u0437\u044B, \u043F\u0440\u043E\u0434\u0430\u0432\u0446\u044B \u0438 \u043E\u0442\u0437\u044B\u0432\u044B" },
      { action: "rimOpenBanks", title: "\u0411\u0430\u043D\u043A\u0438", sub: "\u0411\u0430\u043D\u043A\u043E\u0432\u0441\u043A\u0438\u0435 \u0443\u0447\u0440\u0435\u0436\u0434\u0435\u043D\u0438\u044F, \u0432\u043A\u043B\u0430\u0434\u044B, \u043A\u0440\u0435\u0434\u0438\u0442\u044B \u0438 \u043E\u0431\u0441\u043B\u0443\u0436\u0438\u0432\u0430\u043D\u0438\u0435" },
      { action: "rimOpenRcb", title: "\u0420\u0426\u0411", sub: "\u041A\u043B\u044E\u0447\u0435\u0432\u0430\u044F \u0441\u0442\u0430\u0432\u043A\u0430, \u0440\u0435\u0437\u0435\u0440\u0432\u043D\u044B\u0435 \u043D\u043E\u0440\u043C\u0430\u0442\u0438\u0432\u044B \u0438 \u0440\u0435\u0448\u0435\u043D\u0438\u044F" },
      { action: "rimOpenRinChat", title: "\u0420\u0418\u041D", sub: "\u0420\u0443\u0441\u0441\u043A\u0430\u044F \u0418\u043C\u043F\u0435\u0440\u0430\u0442\u043E\u0440\u0441\u043A\u0430\u044F \u041D\u0435\u0439\u0440\u043E\u0441\u0435\u0442\u044C" },
      { action: "newDirectChat", title: "\u041D\u043E\u0432\u044B\u0439 \u0447\u0430\u0442", sub: "\u041D\u0430\u0439\u0442\u0438 \u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u044F \u0438 \u043D\u0430\u0447\u0430\u0442\u044C \u043F\u0435\u0440\u0435\u043F\u0438\u0441\u043A\u0443" },
      { action: "rimSearch", title: "\u041F\u043E\u0438\u0441\u043A", sub: "\u041F\u043E\u0438\u0441\u043A \u043F\u043E \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u044F\u043C \u0438 \u043C\u0430\u0442\u0435\u0440\u0438\u0430\u043B\u0430\u043C RIM" },
      { action: "openPinnedMessages", title: "\u0417\u0430\u043A\u0440\u0435\u043F\u043B\u0451\u043D\u043D\u043E\u0435", sub: "\u0421\u043E\u0445\u0440\u0430\u043D\u0451\u043D\u043D\u044B\u0435 \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u044F \u0442\u0435\u043A\u0443\u0449\u0435\u0433\u043E \u0447\u0430\u0442\u0430" },
      { action: "openNotificationSettings", title: "\u0423\u0432\u0435\u0434\u043E\u043C\u043B\u0435\u043D\u0438\u044F", sub: "\u041D\u0430\u0441\u0442\u0440\u043E\u0439\u043A\u0430 \u043E\u043F\u043E\u0432\u0435\u0449\u0435\u043D\u0438\u0439" },
      { action: "rimOpenBots", title: "\u0411\u043E\u0442\u044B \u0438 \u0426\u0430\u0440\u044C-\u0431\u043E\u0442", sub: "\u0421\u043E\u0437\u0434\u0430\u043D\u0438\u0435 \u0438 \u043D\u0430\u0441\u0442\u0440\u043E\u0439\u043A\u0430 \u0431\u043E\u0442\u043E\u0432" },
      { action: "openMorePage", title: "\u0414\u043E\u043F\u043E\u043B\u043D\u0438\u0442\u0435\u043B\u044C\u043D\u044B\u0435 \u0438\u043D\u0441\u0442\u0440\u0443\u043C\u0435\u043D\u0442\u044B", sub: "\u041E\u0441\u0442\u0430\u043B\u044C\u043D\u044B\u0435 \u0444\u0443\u043D\u043A\u0446\u0438\u0438 RIM" }
    ];
    if (this.window?.isImperator?.() === true) items.push({ action: "rimOpenZladenSettings", title: "\u2699 \u041D\u0430\u0441\u0442\u0440\u043E\u0438\u0442\u044C \u0417\u043B\u044B\u0434\u044E", sub: "\u0418\u043C\u044F, \u0430\u0432\u0430\u0442\u0430\u0440 \u0438 \u0441\u0441\u044B\u043B\u043A\u0430 \u0441\u0438\u0441\u0442\u0435\u043C\u043D\u043E\u0433\u043E \u043F\u043E\u043C\u043E\u0449\u043D\u0438\u043A\u0430" });
    if (!section) {
      this.openPage?.("\u0418\u043D\u0441\u0442\u0440\u0443\u043C\u0435\u043D\u0442\u044B", this.#gridHtml(items));
      return;
    }
    const body = section.querySelector(".rim-section-body") || section;
    this.#paintGrid(body, items);
  }
}
export {
  NavigationPagesController
};
