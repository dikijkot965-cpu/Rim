import { bindOwnedGlobal } from "../core/global-lease.js";
function errorMessage(error) {
  return error instanceof Error ? error.message : String(error);
}
function invokeSafely(operation, logger, event) {
  try {
    const result = operation?.();
    if (result && typeof result.then === "function") {
      void Promise.resolve(result).catch((error) => {
        logger?.warn?.(event, { message: errorMessage(error) });
      });
    }
  } catch (error) {
    logger?.warn?.(event, { message: errorMessage(error) });
  }
}
class NavigationSectionController {
  document;
  window;
  loadChannels;
  loadMusic;
  logger;
  globalCleanup = null;
  constructor({
    documentRef = globalThis.document,
    windowRef = globalThis.window,
    loadChannels = async () => {
    },
    loadMusic = async () => {
    },
    logger = null
  } = {}) {
    this.document = documentRef;
    this.window = windowRef;
    this.loadChannels = loadChannels;
    this.loadMusic = loadMusic;
    this.logger = logger;
  }
  show(section) {
    const doc = this.document;
    const win = this.window;
    const requested = String(section || "chats");
    const name = ["chats", "feed", "channels", "music"].includes(requested) ? requested : "chats";
    try {
      win.currentSection = name;
    } catch {
    }
    const createButton = doc.getElementById("rimCreateHandle");
    const createFab = doc.getElementById("rimCreateFab");
    if (createButton) createButton.hidden = name !== "chats";
    if (createFab) createFab.hidden = name !== "chats";
    for (const id of ["moreSection", "toolsSection"]) {
      const element = doc.getElementById(id);
      if (element) {
        element.classList.add("hidden");
        element.style.display = "none";
      }
    }
    for (const id of ["tabMoreFull", "tabToolsFull"]) {
      const tab = doc.getElementById(id);
      tab?.classList.remove("selected");
      tab?.removeAttribute("aria-current");
    }
    for (const key of ["chats", "feed", "channels", "music"]) {
      const sectionElement = doc.getElementById(`${key}Section`);
      if (!sectionElement) continue;
      const active = key === name;
      sectionElement.classList.toggle("hidden", !active);
      sectionElement.style.display = key === "chats" || key === "feed" ? active ? "flex" : "none" : active ? "" : "none";
      const tabId = `tab${key.charAt(0).toUpperCase()}${key.slice(1)}`;
      const tab = doc.getElementById(tabId);
      tab?.classList.toggle("selected", active);
      if (active) tab?.setAttribute("aria-current", "page");
      else tab?.removeAttribute("aria-current");
    }
    try {
      doc.getElementById("app")?.classList.remove("rim-chat-focus");
      doc.getElementById("chatWindow")?.classList.remove("open", "mobile-active");
    } catch {
    }
    if (name === "feed") {
      invokeSafely(() => win.renderFeedList?.(), this.logger, "section.feed.render");
      invokeSafely(() => win.rimLoadFeedTopics?.(), this.logger, "section.feed.topics");
    }
    if (name === "channels") invokeSafely(this.loadChannels, this.logger, "section.channels.load");
    if (name === "music") invokeSafely(this.loadMusic, this.logger, "section.music.load");
  }
  bindGlobals() {
    const win = this.window;
    if (this.globalCleanup) return;
    this.globalCleanup = bindOwnedGlobal(win, "showSection", (section) => this.show(section));
  }
  dispose() {
    this.globalCleanup?.();
    this.globalCleanup = null;
  }
}
export {
  NavigationSectionController
};
