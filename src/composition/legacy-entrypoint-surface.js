import { LegacyEntrypointRegistry } from "../application/legacy-entrypoint-registry.js";
function errorMessage(error) {
  return error instanceof Error ? error.message : String(error ?? "Unknown error");
}
function bindLegacyEntrypointSurface({
  conversationList,
  conversationState,
  messageListRenderer,
  messageDecorations,
  readReceipts,
  logger,
  lifecycle,
  windowRef = globalThis.window
} = {}) {
  const win = windowRef;
  const entrypoints = new LegacyEntrypointRegistry(win);
  lifecycle?.add?.(() => entrypoints.dispose());
  entrypoints.wrap("renderConversationList", () => function() {
    conversationState.sort();
    conversationList.paintList();
    void conversationList.refresh().catch((error) => {
      logger?.warn?.("chat.list.enrich.failed", { message: errorMessage(error) });
    });
  });
  entrypoints.wrap("loadConversations", () => async function() {
    try {
      const result = await conversationList.load();
      await conversationState.hydrateActivity();
      conversationState.sort();
      await conversationState.refreshUnread();
      return result;
    } catch (error) {
      logger?.error?.("conversations.list.modular.load.failed", error);
      throw error;
    }
  });
  entrypoints.wrap("initializeApp", (original) => async function(...args) {
    const result = await original.apply(this, args);
    await conversationState.startRealtime();
    return result;
  });
  entrypoints.wrap("renderMessages", () => async function() {
    await messageListRenderer.render();
    try {
      Promise.resolve(messageDecorations.decorate()).catch((error) => logger?.warn?.("messages.decorations.background.failed", { message: errorMessage(error) }));
    } catch (error) {
      logger?.warn?.("messages.decorations.start.failed", { message: errorMessage(error) });
    }
    try {
      Promise.resolve(readReceipts.render()).catch((error) => logger?.warn?.("messages.receipts.background.failed", { message: errorMessage(error) }));
    } catch (error) {
      logger?.warn?.("messages.receipts.start.failed", { message: errorMessage(error) });
    }
  });
  const previousMarkRead = win.markConversationRead;
  const markRead = () => conversationState.markActiveConversationRead();
  win.markConversationRead = markRead;
  lifecycle?.add?.(() => {
    if (win.markConversationRead === markRead) {
      if (typeof previousMarkRead === "function") win.markConversationRead = previousMarkRead;
      else delete win.markConversationRead;
    }
  });
  logger?.info?.("composition.modularEntrypoints.bound", {});
  return { entrypoints };
}
export {
  bindLegacyEntrypointSurface
};
