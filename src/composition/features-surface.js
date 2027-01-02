import { FavoritesWorkspace } from "../features/favorites-workspace.js";
import { LiteWriterWorkspace } from "../features/lite-writer.js";
import { LocalMusicLibrary } from "../features/local-music.js";
function bindOwnedRoute(win, key, handler) {
  const previous = win[key];
  win[key] = handler;
  return () => {
    if (win[key] !== handler) return;
    if (previous === void 0) delete win[key];
    else win[key] = previous;
  };
}
function errorMessage(error) {
  return error instanceof Error ? error.message : String(error ?? "\u041D\u0435\u0438\u0437\u0432\u0435\u0441\u0442\u043D\u0430\u044F \u043E\u0448\u0438\u0431\u043A\u0430");
}
function bindFeaturesSurface({
  client,
  getUser,
  getMessages,
  conversationList,
  logger,
  lifecycle,
  documentRef = globalThis.document,
  windowRef = globalThis.window
} = {}) {
  const win = windowRef;
  const doc = documentRef;
  const routeCleanups = [];
  const bindRoute = (key, handler) => {
    routeCleanups.push(bindOwnedRoute(win, key, handler));
  };
  const writer = new LiteWriterWorkspace({ db: client, getUser, logger });
  const musicRoot = doc.createElement("div");
  musicRoot.id = "rimLocalMusicRoot";
  const musicSection = doc.getElementById("musicSection");
  if (musicSection) musicSection.replaceChildren(musicRoot);
  else doc.body.append(musicRoot);
  const music = new LocalMusicLibrary({ root: musicRoot, logger, client, getUser });
  const loadMusic = async () => {
    try {
      const section = doc.getElementById("musicSection");
      if (section && music.root && !section.contains(music.root)) {
        section.replaceChildren(music.root);
      }
      await music.render?.();
      return true;
    } catch (error) {
      logger?.warn?.("music.open.failed", { message: errorMessage(error) });
      const panel = doc.createElement("section");
      panel.className = "rim-music-open-error";
      panel.setAttribute("role", "alert");
      panel.style.cssText = "min-height:220px;display:grid;align-content:center;justify-items:center;gap:10px;padding:24px;text-align:center";
      const title = doc.createElement("h2");
      title.textContent = "\u041C\u0443\u0437\u044B\u043A\u0430 \u0432\u0440\u0435\u043C\u0435\u043D\u043D\u043E \u043D\u0435\u0434\u043E\u0441\u0442\u0443\u043F\u043D\u0430";
      const detail = doc.createElement("p");
      detail.textContent = errorMessage(error).slice(0, 240);
      const retry = doc.createElement("button");
      retry.type = "button";
      retry.className = "action-btn";
      retry.textContent = "\u041F\u043E\u0432\u0442\u043E\u0440\u0438\u0442\u044C \u0437\u0430\u0433\u0440\u0443\u0437\u043A\u0443";
      retry.addEventListener("click", () => {
        void win.loadMusic?.();
      });
      panel.append(title, detail, retry);
      music.root?.replaceChildren?.(panel);
      return false;
    }
  };
  bindRoute("loadMusic", loadMusic);
  bindRoute("rimOpenMusic", loadMusic);
  const uploadMusic = async () => {
    try {
      const input = doc.createElement("input");
      input.type = "file";
      input.accept = "audio/*,.mp3,.m4a,.ogg,.wav,.flac,.aac";
      input.multiple = true;
      input.onchange = async () => {
        try {
          const files = input.files;
          if (files?.length) await music.addFiles(files);
        } catch (error) {
          win.toast?.(errorMessage(error));
        }
      };
      input.click();
    } catch (error) {
      logger?.warn?.("music.upload.failed", error);
    }
  };
  bindRoute("uploadMusic", uploadMusic);
  const favorites = new FavoritesWorkspace({
    db: client,
    getUser,
    writer: () => win.rimOpenWriter?.(),
    logger
  });
  const openWriter = async () => {
    try {
      await writer.open();
    } catch (error) {
      logger?.error?.("writer.open.failed", error);
      win.alert?.(`\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u043E\u0442\u043A\u0440\u044B\u0442\u044C Lite Writer: ${errorMessage(error)}`);
    }
  };
  bindRoute("rimOpenWriter", openWriter);
  bindRoute("rimSaveDocument", () => writer.save());
  bindRoute("rimNewDocument", () => writer.newDocument());
  bindRoute("rimSelectDocument", (id) => writer.select(id));
  bindRoute("rimWriterBack", () => writer.back());
  const openFavorites = async () => {
    if (writer.root?.isConnected) await writer.closeForNavigation();
    favorites.mount();
  };
  bindRoute("openFavorites", openFavorites);
  const saveMessageToFavorites = async (id) => {
    const messages = getMessages?.() || [];
    const message = messages.find((item) => String(item.id) === String(id));
    if (!message) {
      win.alert?.("\u0421\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0435 \u043D\u0435 \u043D\u0430\u0439\u0434\u0435\u043D\u043E \u0432 \u0442\u0435\u043A\u0443\u0449\u0435\u0439 \u043F\u0435\u0440\u0435\u043F\u0438\u0441\u043A\u0435.");
      return;
    }
    await favorites.saveMessage(message);
    try {
      conversationList?.touchFavoritesActivity?.();
      conversationList?.ensureFavoritesRow?.();
    } catch {
    }
  };
  bindRoute("rimSaveMessageToFavorites", saveMessageToFavorites);
  const previousOwnership = win.__RIM_FEATURES_SURFACE_OWNED;
  win.__RIM_FEATURES_SURFACE_OWNED = true;
  lifecycle?.add?.(() => {
    // A surface teardown must not leave the full-screen Favorites overlay
    // attached to the document after its routes and owners have been released.
    favorites.close({ restoreChatList: false });
    for (const cleanup of routeCleanups.reverse()) cleanup();
    if (win.__RIM_FEATURES_SURFACE_OWNED === true) {
      if (previousOwnership === void 0) delete win.__RIM_FEATURES_SURFACE_OWNED;
      else win.__RIM_FEATURES_SURFACE_OWNED = previousOwnership;
    }
  });
  logger?.info?.("composition.featuresSurface.bound", {});
  return { favorites, writer, music };
}
export {
  bindFeaturesSurface
};
