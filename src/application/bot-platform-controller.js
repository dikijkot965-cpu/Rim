function errorMessage(error) {
  if (error instanceof Error) return error.message;
  if (typeof error === "object" && error !== null && "message" in error && typeof error.message === "string") return error.message;
  return String(error);
}
import { escapeHtml } from "../core/html.js";
function esc(value) {
  return escapeHtml(value);
}
function normalizeBotProjectPath(path) {
  const value = String(path ?? "").trim();
  if (!value || value.length > 240 || value.startsWith("/") || /^[A-Za-z]:/.test(value) || value.includes("\\") || /[\u0000-\u001f\u007f]/.test(value)) {
    throw new Error("\u041D\u0435\u0434\u043E\u043F\u0443\u0441\u0442\u0438\u043C\u043E\u0435 \u0438\u043C\u044F \u0444\u0430\u0439\u043B\u0430 \u043F\u0440\u043E\u0435\u043A\u0442\u0430.");
  }
  const segments = value.split("/");
  if (segments.some((segment) => !segment || segment === "." || segment === ".." || segment.length > 100)) {
    throw new Error("\u041F\u0443\u0442\u044C \u0444\u0430\u0439\u043B\u0430 \u043F\u0440\u043E\u0435\u043A\u0442\u0430 \u0441\u043E\u0434\u0435\u0440\u0436\u0438\u0442 \u043D\u0435\u0434\u043E\u043F\u0443\u0441\u0442\u0438\u043C\u044B\u0439 \u0441\u0435\u0433\u043C\u0435\u043D\u0442.");
  }
  if (!/\.(?:js|mjs|ts|json|txt|md)$/i.test(segments[segments.length - 1] ?? "")) {
    throw new Error("\u041D\u0435\u043F\u043E\u0434\u0434\u0435\u0440\u0436\u0438\u0432\u0430\u0435\u043C\u044B\u0439 \u0442\u0438\u043F \u0444\u0430\u0439\u043B\u0430 \u043F\u0440\u043E\u0435\u043A\u0442\u0430.");
  }
  return value;
}
class BotPlatformController {
  client;
  document;
  notify;
  logger;
  root = null;
  busy = false;
  selectedBot = null;
  editorTimer = null;
  project = null;
  savePromise = null;
  viewEpoch = 0;
  click;
  submit;
  input;
  constructor({ client, documentRef = globalThis.document, notify = () => {
  }, logger = null } = {}) {
    this.client = client;
    this.document = documentRef;
    this.notify = notify;
    this.logger = logger;
    this.click = (event) => {
      void this.#onClick(event).catch((error) => {
        this.logger?.warn?.("bot.editor.action_failed", { message: errorMessage(error) });
        this.notify("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u0432\u044B\u043F\u043E\u043B\u043D\u0438\u0442\u044C \u0434\u0435\u0439\u0441\u0442\u0432\u0438\u0435: " + (errorMessage(error) || "\u043E\u0448\u0438\u0431\u043A\u0430"));
      });
    };
    this.submit = (event) => {
      void this.#onSubmit(event).catch((error) => {
        this.logger?.warn?.("bot.editor.submit_failed", { message: errorMessage(error) });
        this.notify("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u0432\u044B\u043F\u043E\u043B\u043D\u0438\u0442\u044C \u0434\u0435\u0439\u0441\u0442\u0432\u0438\u0435: " + (errorMessage(error) || "\u043E\u0448\u0438\u0431\u043A\u0430"));
      });
    };
    this.input = this.#onEditorInput.bind(this);
  }
  async open() {
    const viewEpoch = ++this.viewEpoch;
    const tools = this.document?.getElementById?.("toolsSection");
    if (!tools) return;
    let section = this.document?.getElementById?.("botsSection");
    if (!section) {
      section = this.document.createElement("section");
      section.id = "botsSection";
      section.className = "rim-bots-workspace";
      tools.append(section);
    }
    tools.querySelector(".rim-page-grid")?.setAttribute("hidden", "");
    this.root = section;
    section.hidden = false;
    section.innerHTML = this.#shell();
    section.removeEventListener("click", this.click);
    section.addEventListener("click", this.click);
    section.removeEventListener("submit", this.submit);
    section.addEventListener("submit", this.submit);
    section.removeEventListener("input", this.input);
    section.addEventListener("input", this.input);
    section.onchange = async (event) => {
      const activeEpoch = this.viewEpoch;
      const input = event.target;
      if (!input?.matches?.("[data-bot-code-file]") || !input.files?.[0]) return;
      const files = Array.from(input.files);
      try {
        for (const item of files) {
          const code = await item.text();
          if (activeEpoch !== this.viewEpoch) return;
          if (item.name === "index.js" || !section.querySelector("[data-bot-code-editor]")?.value) {
            const editor = section.querySelector("[data-bot-code-editor]");
            if (editor) editor.value = code;
          }
          await this.#saveProjectFile(item.name, code);
          if (activeEpoch !== this.viewEpoch) return;
        }
        await this.#renderProjectFiles(activeEpoch);
        if (activeEpoch !== this.viewEpoch) return;
        this.#setEditorStatus(`${files.length} \u0444\u0430\u0439\u043B(\u043E\u0432) \u0437\u0430\u0433\u0440\u0443\u0436\u0435\u043D\u043E \u0438 \u0441\u043E\u0445\u0440\u0430\u043D\u0435\u043D\u043E \u0432 \u043F\u0440\u043E\u0435\u043A\u0442\u0435`);
      } catch (error) {
        if (activeEpoch === this.viewEpoch) {
          this.#setEditorStatus(`\u041E\u0448\u0438\u0431\u043A\u0430 \u0437\u0430\u0433\u0440\u0443\u0437\u043A\u0438: ${errorMessage(error) || "\u043D\u0435\u0438\u0437\u0432\u0435\u0441\u0442\u043D\u0430\u044F \u043E\u0448\u0438\u0431\u043A\u0430"}`);
          this.notify("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u0437\u0430\u0433\u0440\u0443\u0437\u0438\u0442\u044C \u0444\u0430\u0439\u043B\u044B \u043F\u0440\u043E\u0435\u043A\u0442\u0430: " + (errorMessage(error) || "\u043E\u0448\u0438\u0431\u043A\u0430"));
        }
      } finally {
        input.value = "";
      }
    };
    await this.refresh(viewEpoch);
  }
  #shell() {
    return `<section class="rim-bots-page"><header><button type="button" class="action-btn" data-bot-action="back">\u2190 \u0418\u043D\u0441\u0442\u0440\u0443\u043C\u0435\u043D\u0442\u044B</button><div><span class="eyebrow">RIM DEVELOPER PLATFORM</span><h2>\u0411\u043E\u0442\u044B \u0420\u0418\u041C</h2><p>\u0421\u043E\u0437\u0434\u0430\u0432\u0430\u0439 \u0430\u0432\u0442\u043E\u043C\u0430\u0442\u0438\u0437\u0438\u0440\u043E\u0432\u0430\u043D\u043D\u044B\u0435 \u0430\u043A\u043A\u0430\u0443\u043D\u0442\u044B, \u043F\u043E\u0434\u043A\u043B\u044E\u0447\u0430\u0439 \u0441\u043E\u0431\u0441\u0442\u0432\u0435\u043D\u043D\u0443\u044E \u043B\u043E\u0433\u0438\u043A\u0443 \u0438 \u0443\u043F\u0440\u0430\u0432\u043B\u044F\u0439 \u043A\u043E\u043C\u0430\u043D\u0434\u0430\u043C\u0438.</p></div><div class="bot-mark">\u2318</div></header><form class="rim-bot-create"><h3>\u0421\u043E\u0437\u0434\u0430\u0442\u044C \u0431\u043E\u0442\u0430</h3><label>\u0418\u043C\u044F \u0431\u043E\u0442\u0430<input name="display_name" maxlength="40" required placeholder="\u041D\u0430\u043F\u0440\u0438\u043C\u0435\u0440, \u0418\u0440\u0438\u0441"></label><label>Username<input name="username" maxlength="24" required placeholder="iris_helperbot"><small>\u041B\u0430\u0442\u0438\u043D\u0438\u0446\u0430, \u0446\u0438\u0444\u0440\u044B \u0438 _. Username \u0434\u043E\u043B\u0436\u0435\u043D \u043E\u043A\u0430\u043D\u0447\u0438\u0432\u0430\u0442\u044C\u0441\u044F \u043D\u0430 bot.</small></label><label>\u041E\u043F\u0438\u0441\u0430\u043D\u0438\u0435<textarea name="description" maxlength="512" rows="2" placeholder="\u0427\u0442\u043E \u0443\u043C\u0435\u0435\u0442 \u044D\u0442\u043E\u0442 \u0431\u043E\u0442?"></textarea></label><button class="primary-btn" type="submit">\uFF0B \u0421\u043E\u0437\u0434\u0430\u0442\u044C \u0431\u043E\u0442\u0430</button></form><section class="rim-bot-token-result" hidden></section><div class="rim-bot-list-head"><h3>\u041C\u043E\u0438 \u0431\u043E\u0442\u044B</h3><button type="button" data-bot-action="refresh">\u041E\u0431\u043D\u043E\u0432\u0438\u0442\u044C</button></div><div class="rim-bot-list"><div class="rim-bot-loading">\u0417\u0430\u0433\u0440\u0443\u0437\u043A\u0430 \u0431\u043E\u0442\u043E\u0432\u2026</div></div><footer><b>Bot API</b><p>\u0411\u043E\u0442\u044B \u043F\u043E\u043B\u0443\u0447\u0430\u044E\u0442 \u043E\u0431\u043D\u043E\u0432\u043B\u0435\u043D\u0438\u044F \u0447\u0435\u0440\u0435\u0437 \u0441\u0435\u0440\u0432\u0435\u0440\u043D\u044B\u0439 runtime. \u0418\u0441\u0445\u043E\u0434\u043D\u0438\u043A\u0438 \u0441\u043E\u0445\u0440\u0430\u043D\u044F\u044E\u0442\u0441\u044F \u0432 \u043F\u0440\u043E\u0435\u043A\u0442\u0435; \u0437\u0430\u043F\u0443\u0441\u043A \u0432\u044B\u043F\u043E\u043B\u043D\u044F\u0435\u0442\u0441\u044F \u0432 \u043E\u0442\u0434\u0435\u043B\u044C\u043D\u043E\u043C \u0438\u0437\u043E\u043B\u0438\u0440\u043E\u0432\u0430\u043D\u043D\u043E\u043C \u043F\u0440\u043E\u0446\u0435\u0441\u0441\u0435, \u0430 \u043D\u0435 \u0432\u043D\u0443\u0442\u0440\u0438 \u0438\u043D\u0442\u0435\u0440\u0444\u0435\u0439\u0441\u0430 \u0420\u0418\u041C\u0430.</p></footer></section>`;
  }
  #draftKey(botId) {
    return `rim.bot.editor.v1:${String(botId)}`;
  }
  async #editorTemplate(bot) {
    const viewEpoch = ++this.viewEpoch;
    const pendingEditorTimer = this.editorTimer;
    this.editorTimer = null;
    if (pendingEditorTimer !== null) globalThis.clearTimeout(pendingEditorTimer);
    this.project = null;
    this.selectedBot = bot;
    const project = await this.#ensureProject(bot);
    if (viewEpoch !== this.viewEpoch) return;
    this.project = project;
    const { data: file } = await this.client.from("rim_bot_project_files").select("content").eq("project_id", project.id).eq("path", project.entry_file || "index.js").maybeSingle();
    if (viewEpoch !== this.viewEpoch || this.project !== project || this.selectedBot !== bot) return;
    const code = file?.content || `// RIM Bot API \u2014 runtime sandbox
// Register an event handler. The runtime injects no Node.js globals or unrestricted network access.
RIM.onMessage(async update => {
  const message = update.message;
  if (!message) return;
  if (message.text === '/start') {
    await RIM.sendMessage(message.chat_id, '\u041F\u0440\u0438\u0432\u0435\u0442! \u042F \u0440\u0430\u0431\u043E\u0442\u0430\u044E \u043D\u0430 RIM Bot Runtime.');
  }
});
`;
    const editorRoot = this.root;
    if (!editorRoot) return;
    editorRoot.innerHTML = `<section class="rim-bot-editor"><header><button type="button" class="action-btn" data-bot-action="editor-back">\u2190 \u041A \u0441\u043F\u0438\u0441\u043A\u0443 \u0431\u043E\u0442\u043E\u0432</button><div><span class="eyebrow">BOT WORKSPACE</span><h2>${esc(bot.display_name)} \xB7 \u0440\u0435\u0434\u0430\u043A\u0442\u043E\u0440</h2><small>@${esc(bot.username)}</small></div></header><div class="rim-bot-editor-toolbar"><label class="action-btn">\u0417\u0430\u0433\u0440\u0443\u0437\u0438\u0442\u044C \u0444\u0430\u0439\u043B\u044B<input type="file" accept=".js,.mjs,.ts,.json,.txt,.md" multiple data-bot-code-file hidden></label><button type="button" class="action-btn" data-bot-action="editor-new-file">\u041D\u043E\u0432\u044B\u0439 \u0444\u0430\u0439\u043B</button><button type="button" class="action-btn" data-bot-action="editor-save">\u0421\u043E\u0445\u0440\u0430\u043D\u0438\u0442\u044C</button><button type="button" class="action-btn" data-bot-action="editor-run">\u0417\u0430\u043F\u0443\u0441\u0442\u0438\u0442\u044C</button><button type="button" class="action-btn" data-bot-action="editor-stop">\u041E\u0441\u0442\u0430\u043D\u043E\u0432\u0438\u0442\u044C</button><button type="button" class="action-btn" data-bot-action="editor-copy">\u041A\u043E\u043F\u0438\u0440\u043E\u0432\u0430\u0442\u044C</button><button type="button" class="action-btn" data-bot-action="editor-download">\u0421\u043A\u0430\u0447\u0430\u0442\u044C index.js</button></div><div class="rim-bot-project-files" data-bot-project-files></div><textarea spellcheck="false" autocapitalize="off" autocomplete="off" autocorrect="off" data-bot-code-editor aria-label="\u0418\u0441\u0445\u043E\u0434\u043D\u044B\u0439 \u043A\u043E\u0434 \u0431\u043E\u0442\u0430">${esc(code)}</textarea><div class="rim-bot-editor-status" data-bot-editor-status>\u041F\u0440\u043E\u0435\u043A\u0442 \u0437\u0430\u0433\u0440\u0443\u0436\u0435\u043D \xB7 \u0430\u0432\u0442\u043E\u0441\u043E\u0445\u0440\u0430\u043D\u0435\u043D\u0438\u0435 \u0432 Supabase</div><div class="rim-bot-editor-note"><b>\u0418\u0437\u043E\u043B\u0438\u0440\u043E\u0432\u0430\u043D\u043D\u044B\u0439 runtime</b><p>\u041A\u043E\u0434 \u0445\u0440\u0430\u043D\u0438\u0442\u0441\u044F \u0432 \u043F\u0440\u043E\u0435\u043A\u0442\u0435 \u0438 \u0437\u0430\u043F\u0443\u0441\u043A\u0430\u0435\u0442\u0441\u044F \u043E\u0442\u0434\u0435\u043B\u044C\u043D\u044B\u043C \u0441\u0435\u0440\u0432\u0438\u0441\u043E\u043C \u043D\u0430 \u0431\u0430\u0437\u0435 isolated-vm. \u0421\u0430\u043C\u043E \u043E\u043A\u043D\u043E \u0440\u0435\u0434\u0430\u043A\u0442\u043E\u0440\u0430 \u043D\u0435 \u0438\u0441\u043F\u043E\u043B\u043D\u044F\u0435\u0442 \u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u044C\u0441\u043A\u0438\u0439 \u043A\u043E\u0434. \u0414\u043B\u044F \u0437\u0430\u043F\u0443\u0441\u043A\u0430 \u043D\u0435\u043E\u0431\u0445\u043E\u0434\u0438\u043C \u0443\u0441\u0442\u0430\u043D\u043E\u0432\u043B\u0435\u043D\u043D\u044B\u0439 RIM Bot Runtime; \u0438\u043D\u0441\u0442\u0440\u0443\u043A\u0446\u0438\u0438 \u043D\u0430\u0445\u043E\u0434\u044F\u0442\u0441\u044F \u0432 bot-runtime/README.md.</p></div></section>`;
    editorRoot.dataset.editorBotId = String(bot.id);
    editorRoot.dataset.activeFile = project.entry_file || "index.js";
    await this.#renderProjectFiles(viewEpoch);
    if (viewEpoch !== this.viewEpoch || this.project !== project || this.selectedBot !== bot) return;
    const { data: runtime } = await this.client.from("rim_bot_runtime_state").select("actual_state,heartbeat_at,last_error_code").eq("bot_id", bot.id).maybeSingle();
    if (viewEpoch !== this.viewEpoch || this.project !== project || this.selectedBot !== bot) return;
    this.#setEditorStatus(`Runtime: ${runtime?.actual_state || "\u043D\u0435 \u043F\u043E\u0434\u043A\u043B\u044E\u0447\u0451\u043D"}${runtime?.last_error_code ? " \xB7 " + runtime.last_error_code : ""}`);
  }
  async #ensureProject(bot) {
    const { data: authData } = await this.client.auth.getUser();
    const ownerId = authData?.user?.id;
    if (!ownerId) throw new Error("\u0422\u0440\u0435\u0431\u0443\u0435\u0442\u0441\u044F \u0430\u0432\u0442\u043E\u0440\u0438\u0437\u0430\u0446\u0438\u044F.");
    let { data, error } = await this.client.from("rim_bot_projects").select("*").eq("bot_id", bot.id).maybeSingle();
    if (error) throw error;
    if (!data) {
      const created = await this.client.from("rim_bot_projects").insert({ bot_id: bot.id, owner_id: ownerId, name: `${bot.display_name} \u2014 \u043F\u0440\u043E\u0435\u043A\u0442`, entry_file: "index.js" }).select("*").single();
      if (created.error) throw created.error;
      data = created.data;
    }
    return data;
  }
  async #saveProjectFile(path, content) {
    const project = this.project;
    const bot = this.selectedBot;
    if (!project || !bot) throw new Error("\u0421\u043D\u0430\u0447\u0430\u043B\u0430 \u043E\u0442\u043A\u0440\u043E\u0439 \u043F\u0440\u043E\u0435\u043A\u0442 \u0431\u043E\u0442\u0430.");
    const safePath = normalizeBotProjectPath(path || "index.js");
    const { data: authData, error: authError } = await this.client.auth.getUser();
    if (authError) throw authError;
    const ownerId = authData?.user?.id;
    if (!ownerId) throw new Error("\u0421\u0435\u0441\u0441\u0438\u044F \u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u044F \u043D\u0435\u0434\u043E\u0441\u0442\u0443\u043F\u043D\u0430.");
    if (this.project !== project || this.selectedBot !== bot) throw new Error("\u041A\u043E\u043D\u0442\u0435\u043A\u0441\u0442 \u043F\u0440\u043E\u0435\u043A\u0442\u0430 \u0438\u0437\u043C\u0435\u043D\u0438\u043B\u0441\u044F. \u041F\u043E\u0432\u0442\u043E\u0440\u0438\u0442\u0435 \u0441\u043E\u0445\u0440\u0430\u043D\u0435\u043D\u0438\u0435.");
    const extension = safePath.slice(safePath.lastIndexOf(".") + 1).toLowerCase();
    const language = extension === "json" ? "json" : extension === "ts" ? "typescript" : extension === "md" ? "markdown" : "javascript";
    const { error } = await this.client.from("rim_bot_project_files").upsert({ project_id: project.id, owner_id: ownerId, path: safePath, language, content: String(content), updated_at: (/* @__PURE__ */ new Date()).toISOString() }, { onConflict: "project_id,path" });
    if (error) throw error;
    return safePath;
  }
  async #renderProjectFiles(viewEpoch = this.viewEpoch) {
    const project = this.project;
    const host = this.root?.querySelector("[data-bot-project-files]");
    if (!host || !project) return;
    const { data, error } = await this.client.from("rim_bot_project_files").select("path,byte_length").eq("project_id", project.id).order("path");
    if (viewEpoch !== this.viewEpoch || project !== this.project || host !== this.root?.querySelector("[data-bot-project-files]")) return;
    if (error) {
      host.textContent = "\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u0437\u0430\u0433\u0440\u0443\u0437\u0438\u0442\u044C \u0441\u043F\u0438\u0441\u043E\u043A \u0444\u0430\u0439\u043B\u043E\u0432";
      return;
    }
    host.innerHTML = (data || []).map((f) => `<button type="button" data-bot-file="${esc(f.path)}">${esc(f.path)} <small>${Number(f.byte_length || 0).toLocaleString()} \u0411</small></button>`).join("") || "<span>\u041D\u0435\u0442 \u0444\u0430\u0439\u043B\u043E\u0432</span>";
  }
  #setEditorStatus(message) {
    const status = this.root?.querySelector("[data-bot-editor-status]");
    if (status) status.textContent = message;
  }
  async #saveEditor(options = {}) {
    if (this.savePromise) await this.savePromise;
    const operation = this.#persistEditor(options);
    this.savePromise = operation;
    try {
      return await operation;
    } finally {
      if (this.savePromise === operation) this.savePromise = null;
    }
  }
  async #persistEditor({ snapshot = false } = {}) {
    const editor = this.root?.querySelector("[data-bot-code-editor]");
    const project = this.project;
    const bot = this.selectedBot;
    const activeFile = this.root?.dataset?.activeFile || project?.entry_file || "index.js";
    if (!editor || !project || !bot) return false;
    this.#setEditorStatus("\u0421\u043E\u0445\u0440\u0430\u043D\u0435\u043D\u0438\u0435 \u043F\u0440\u043E\u0435\u043A\u0442\u0430\u2026");
    try {
      await this.#saveProjectFile(activeFile, editor.value);
      if (project !== this.project || bot !== this.selectedBot) return false;
      const { data: versions, error: versionError } = await this.client.from("rim_bot_projects").select("runtime_version").eq("id", project.id).single();
      if (versionError) throw versionError;
      const nextVersion = Number(versions?.runtime_version || 0) + 1;
      const { error } = await this.client.from("rim_bot_projects").update({ runtime_version: nextVersion, updated_at: (/* @__PURE__ */ new Date()).toISOString() }).eq("id", project.id);
      if (error) throw error;
      if (project !== this.project || bot !== this.selectedBot) return false;
      project.runtime_version = nextVersion;
      if (snapshot) {
        const { data: files, error: filesError } = await this.client.from("rim_bot_project_files").select("path,content").eq("project_id", project.id);
        if (filesError) throw filesError;
        const { data: authData, error: authError } = await this.client.auth.getUser();
        if (authError) throw authError;
        const ownerId = authData?.user?.id;
        if (!ownerId) throw new Error("\u0421\u0435\u0441\u0441\u0438\u044F \u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u044F \u043D\u0435\u0434\u043E\u0441\u0442\u0443\u043F\u043D\u0430 \u0434\u043B\u044F \u0441\u043D\u0438\u043C\u043A\u0430 \u043F\u0440\u043E\u0435\u043A\u0442\u0430.");
        const { error: snapshotError } = await this.client.from("rim_bot_project_versions").insert({ project_id: project.id, owner_id: ownerId, version: nextVersion, snapshot: { files: files || [], saved_at: (/* @__PURE__ */ new Date()).toISOString() } });
        if (snapshotError) throw snapshotError;
      }
      if (project !== this.project || bot !== this.selectedBot) return false;
      this.#setEditorStatus(`\u0421\u043E\u0445\u0440\u0430\u043D\u0435\u043D\u043E \u0432 Supabase \xB7 \u0432\u0435\u0440\u0441\u0438\u044F ${nextVersion}`);
      await this.#renderProjectFiles();
      return true;
    } catch (error) {
      if (project === this.project && bot === this.selectedBot) this.#setEditorStatus(`\u041E\u0448\u0438\u0431\u043A\u0430 \u0441\u043E\u0445\u0440\u0430\u043D\u0435\u043D\u0438\u044F: ${errorMessage(error) || "\u043D\u0435\u0438\u0437\u0432\u0435\u0441\u0442\u043D\u0430\u044F \u043E\u0448\u0438\u0431\u043A\u0430"}`);
      return false;
    }
  }
  #onEditorInput() {
    const editor = this.root?.querySelector?.("[data-bot-code-editor]");
    if (!editor || !this.project) return;
    if (this.editorTimer !== null) clearTimeout(this.editorTimer);
    this.#setEditorStatus("\u0415\u0441\u0442\u044C \u043D\u0435\u0441\u043E\u0445\u0440\u0430\u043D\u0451\u043D\u043D\u044B\u0435 \u0438\u0437\u043C\u0435\u043D\u0435\u043D\u0438\u044F\u2026");
    const viewEpoch = this.viewEpoch;
    this.editorTimer = setTimeout(() => {
      if (viewEpoch === this.viewEpoch) void this.#saveEditor();
    }, 800);
  }
  #downloadEditorCode() {
    const code = this.root?.querySelector("[data-bot-code-editor]")?.value;
    if (typeof code !== "string") return;
    const blob = new Blob([code], { type: "text/javascript;charset=utf-8" });
    const view = this.document?.defaultView;
    if (!view?.URL?.createObjectURL) return;
    const url = view.URL.createObjectURL(blob);
    const anchor = this.document?.createElement("a");
    if (!anchor) {
      view.URL.revokeObjectURL(url);
      return;
    }
    anchor.href = url;
    anchor.download = this.root?.dataset?.activeFile || this.project?.entry_file || "index.js";
    anchor.click();
    setTimeout(() => view.URL.revokeObjectURL(url), 1e3);
  }
  async #invoke(payload) {
    const result = await this.client.functions.invoke("rim-bot-manage", { body: payload });
    if (result.error) throw result.error;
    if (result.data?.error) throw new Error(result.data.error);
    return result.data;
  }
  async refresh(viewEpoch = this.viewEpoch) {
    const host = this.root?.querySelector(".rim-bot-list");
    if (!host) return;
    host.innerHTML = '<div class="rim-bot-loading">\u0417\u0430\u0433\u0440\u0443\u0437\u043A\u0430 \u0431\u043E\u0442\u043E\u0432\u2026</div>';
    try {
      const data = await this.#invoke({ action: "list" });
      if (viewEpoch !== this.viewEpoch || host !== this.root?.querySelector(".rim-bot-list")) return;
      const bots = data.bots || [];
      host.innerHTML = bots.length ? bots.map((bot) => `<article class="rim-bot-card"><div class="rim-bot-avatar">\u2318</div><div class="rim-bot-card-copy"><b>${esc(bot.display_name)}</b><span>@${esc(bot.username)} \xB7 ${bot.is_active ? "\u0410\u043A\u0442\u0438\u0432\u0435\u043D" : "\u041E\u0442\u043A\u043B\u044E\u0447\u0451\u043D"}</span><small>${esc(bot.description || "\u0411\u0435\u0437 \u043E\u043F\u0438\u0441\u0430\u043D\u0438\u044F")}</small></div><button type="button" data-bot-action="editor" data-bot-id="${esc(bot.id)}">\u041A\u043E\u0434</button><button type="button" data-bot-action="rotate" data-bot-id="${esc(bot.id)}" ${bot.is_active ? "" : "disabled"}>\u0421\u043C\u0435\u043D\u0438\u0442\u044C \u0442\u043E\u043A\u0435\u043D</button><button type="button" data-bot-action="revoke" data-bot-id="${esc(bot.id)}" ${bot.is_active ? "" : "disabled"}>\u041E\u0442\u043A\u043B\u044E\u0447\u0438\u0442\u044C</button></article>`).join("") : '<div class="rim-bot-empty">\u041F\u043E\u043A\u0430 \u043D\u0435\u0442 \u0431\u043E\u0442\u043E\u0432. \u0421\u043E\u0437\u0434\u0430\u0439 \u043F\u0435\u0440\u0432\u043E\u0433\u043E \u0432\u044B\u0448\u0435.</div>';
    } catch (error) {
      if (viewEpoch === this.viewEpoch && host === this.root?.querySelector(".rim-bot-list")) host.innerHTML = '<div class="rim-bot-empty">\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u0437\u0430\u0433\u0440\u0443\u0437\u0438\u0442\u044C \u0431\u043E\u0442\u043E\u0432. ' + esc(errorMessage(error)) + "</div>";
    }
  }
  async #onSubmit(event) {
    const form = event.target?.closest(".rim-bot-create");
    if (!form || this.busy) return;
    event.preventDefault();
    this.busy = true;
    const viewEpoch = this.viewEpoch;
    const button = form.querySelector('button[type="submit"]');
    if (button) {
      button.disabled = true;
      button.textContent = "\u0421\u043E\u0437\u0434\u0430\u0451\u043C\u2026";
    }
    try {
      const data = new FormData(form);
      const result = await this.#invoke({ action: "create", display_name: data.get("display_name"), username: data.get("username"), description: data.get("description") });
      if (viewEpoch !== this.viewEpoch || !this.root?.contains(form)) return;
      const host = this.root?.querySelector(".rim-bot-token-result");
      if (!host) throw new Error("\u041D\u0435 \u043D\u0430\u0439\u0434\u0435\u043D \u0431\u043B\u043E\u043A \u0442\u043E\u043A\u0435\u043D\u0430 \u0431\u043E\u0442\u0430.");
      host.hidden = false;
      host.innerHTML = `<div class="token-head"><b>\u0411\u043E\u0442 \u0441\u043E\u0437\u0434\u0430\u043D: @${esc(result.bot.username)}</b><span>\u0422\u043E\u043A\u0435\u043D \u043F\u043E\u043A\u0430\u0437\u044B\u0432\u0430\u0435\u0442\u0441\u044F \u0442\u043E\u043B\u044C\u043A\u043E \u043E\u0434\u0438\u043D \u0440\u0430\u0437</span></div><code>${esc(result.token)}</code><button type="button" data-bot-action="copy-token">\u041A\u043E\u043F\u0438\u0440\u043E\u0432\u0430\u0442\u044C \u0442\u043E\u043A\u0435\u043D</button><p>\u0421\u043E\u0445\u0440\u0430\u043D\u0438 \u0442\u043E\u043A\u0435\u043D \u0432 \u0437\u0430\u0449\u0438\u0449\u0451\u043D\u043D\u043E\u043C \u043C\u0435\u0441\u0442\u0435. \u041F\u043E\u0441\u043B\u0435 \u0437\u0430\u043A\u0440\u044B\u0442\u0438\u044F \u044D\u0442\u043E\u0433\u043E \u044D\u043A\u0440\u0430\u043D\u0430 \u0432\u043E\u0441\u0441\u0442\u0430\u043D\u043E\u0432\u0438\u0442\u044C \u0435\u0433\u043E \u043D\u0435\u043B\u044C\u0437\u044F \u2014 \u043F\u043E\u0442\u0440\u0435\u0431\u0443\u0435\u0442\u0441\u044F \u0440\u043E\u0442\u0430\u0446\u0438\u044F.</p>`;
      host.dataset.token = result.token;
      form.reset();
      await this.refresh();
    } catch (error) {
      this.notify("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u0441\u043E\u0437\u0434\u0430\u0442\u044C \u0431\u043E\u0442\u0430: " + (errorMessage(error) || "\u043E\u0448\u0438\u0431\u043A\u0430"));
    } finally {
      this.busy = false;
      if (button) {
        button.disabled = false;
        button.textContent = "\uFF0B \u0421\u043E\u0437\u0434\u0430\u0442\u044C \u0431\u043E\u0442\u0430";
      }
    }
  }
  async #onClick(event) {
    const viewEpoch = this.viewEpoch;
    const button = event.target?.closest("[data-bot-action],[data-bot-file]");
    if (!button) return;
    if (button.dataset.botAction === "back") {
      this.viewEpoch++;
      if (this.root) this.root.hidden = true;
      const tools = this.document?.getElementById("toolsSection");
      tools?.querySelector(".rim-page-grid")?.removeAttribute("hidden");
      if (this.root) this.root.innerHTML = "";
      return;
    }
    if (button.dataset.botAction === "editor-back") {
      if (!await this.#saveEditor()) return;
      await this.open();
      return;
    }
    if (button.dataset.botAction === "editor") {
      const data = await this.#invoke({ action: "list" });
      if (viewEpoch !== this.viewEpoch) return;
      const bot = (data.bots || []).find((item) => String(item.id) === String(button.dataset.botId));
      if (bot) {
        try {
          await this.#editorTemplate(bot);
        } catch (error) {
          if (viewEpoch === this.viewEpoch) this.notify("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u043E\u0442\u043A\u0440\u044B\u0442\u044C \u043F\u0440\u043E\u0435\u043A\u0442: " + (errorMessage(error) || ""));
        }
      }
      return;
    }
    if (button.dataset.botAction === "editor-save") {
      await this.#saveEditor({ snapshot: true });
      return;
    }
    if (button.dataset.botAction === "editor-new-file") {
      const path = this.document?.defaultView?.prompt("\u0418\u043C\u044F \u043D\u043E\u0432\u043E\u0433\u043E \u0444\u0430\u0439\u043B\u0430", "commands.js");
      if (!path) return;
      try {
        await this.#saveProjectFile(path, "// \u041D\u043E\u0432\u044B\u0439 \u0444\u0430\u0439\u043B \u0431\u043E\u0442\u0430\n");
        if (viewEpoch !== this.viewEpoch) return;
        await this.#renderProjectFiles(viewEpoch);
        if (viewEpoch !== this.viewEpoch) return;
        const editor = this.root?.querySelector("[data-bot-code-editor]");
        if (!editor) return;
        editor.value = "// \u041D\u043E\u0432\u044B\u0439 \u0444\u0430\u0439\u043B \u0431\u043E\u0442\u0430\n";
        const activeRoot = this.root;
        if (activeRoot) activeRoot.dataset.activeFile = path;
        this.#setEditorStatus(`\u0421\u043E\u0437\u0434\u0430\u043D \u0444\u0430\u0439\u043B ${path}`);
      } catch (error) {
        if (viewEpoch === this.viewEpoch) this.notify(errorMessage(error) || "\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u0441\u043E\u0437\u0434\u0430\u0442\u044C \u0444\u0430\u0439\u043B");
      }
      return;
    }
    if (button.dataset.botAction === "editor-stop") {
      const bot = this.selectedBot;
      if (!bot) return;
      const { error } = await this.client.rpc("rim_bot_request_runtime", { p_bot_id: bot.id, p_desired_state: "stopped" });
      if (viewEpoch !== this.viewEpoch || bot !== this.selectedBot) return;
      if (error) this.notify("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u043E\u0441\u0442\u0430\u043D\u043E\u0432\u0438\u0442\u044C: " + error.message);
      else this.#setEditorStatus("\u041E\u0441\u0442\u0430\u043D\u043E\u0432\u043A\u0430 \u0437\u0430\u043F\u0440\u043E\u0448\u0435\u043D\u0430.");
      return;
    }
    if (button.dataset.botAction === "editor-run") {
      const project = this.project, bot = this.selectedBot;
      if (!project || !bot || !await this.#saveEditor({ snapshot: true })) return;
      if (viewEpoch !== this.viewEpoch || project !== this.project || bot !== this.selectedBot) return;
      const activeEntry = this.root?.dataset?.activeFile || "index.js";
      const { error: entryError } = await this.client.from("rim_bot_projects").update({ entry_file: activeEntry, updated_at: (/* @__PURE__ */ new Date()).toISOString() }).eq("id", project.id);
      if (entryError) {
        this.notify("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u0441\u043E\u0445\u0440\u0430\u043D\u0438\u0442\u044C \u0442\u043E\u0447\u043A\u0443 \u0432\u0445\u043E\u0434\u0430: " + entryError.message);
        return;
      }
      if (viewEpoch !== this.viewEpoch || project !== this.project || bot !== this.selectedBot) return;
      const { error } = await this.client.rpc("rim_bot_request_runtime", { p_bot_id: bot.id, p_desired_state: "running" });
      if (viewEpoch !== this.viewEpoch || project !== this.project || bot !== this.selectedBot) return;
      if (error) {
        this.notify("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u043F\u043E\u0441\u0442\u0430\u0432\u0438\u0442\u044C \u0431\u043E\u0442\u0430 \u0432 \u043E\u0447\u0435\u0440\u0435\u0434\u044C: " + error.message);
        return;
      }
      this.#setEditorStatus("\u0417\u0430\u043F\u0443\u0441\u043A \u0437\u0430\u043F\u0440\u043E\u0448\u0435\u043D. \u0415\u0441\u043B\u0438 runtime \u043D\u0435 \u0443\u0441\u0442\u0430\u043D\u043E\u0432\u043B\u0435\u043D, \u0431\u043E\u0442 \u043E\u0441\u0442\u0430\u043D\u0435\u0442\u0441\u044F \u0432 \u043E\u0447\u0435\u0440\u0435\u0434\u0438.");
      this.notify("\u041A\u043E\u043C\u0430\u043D\u0434\u0430 \u0437\u0430\u043F\u0443\u0441\u043A\u0430 \u0441\u043E\u0445\u0440\u0430\u043D\u0435\u043D\u0430.");
      return;
    }
    if (button.dataset.botFile) {
      const project = this.project, bot = this.selectedBot;
      if (!project || !bot || !await this.#saveEditor()) return;
      if (viewEpoch !== this.viewEpoch || project !== this.project || bot !== this.selectedBot) return;
      const path = button.dataset.botFile;
      const { data, error } = await this.client.from("rim_bot_project_files").select("content").eq("project_id", project.id).eq("path", path).maybeSingle();
      if (viewEpoch !== this.viewEpoch || project !== this.project || bot !== this.selectedBot) return;
      if (error) {
        this.notify("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u043E\u0442\u043A\u0440\u044B\u0442\u044C \u0444\u0430\u0439\u043B: " + error.message);
        return;
      }
      const editor = this.root?.querySelector("[data-bot-code-editor]");
      if (editor && data) {
        editor.value = data.content;
        if (this.root) this.root.dataset.activeFile = path;
        this.#setEditorStatus(`\u041E\u0442\u043A\u0440\u044B\u0442 \u0444\u0430\u0439\u043B ${path}`);
      }
      return;
    }
    if (button.dataset.botAction === "editor-download") {
      this.#downloadEditorCode();
      return;
    }
    if (button.dataset.botAction === "editor-copy") {
      const code = this.root?.querySelector("[data-bot-code-editor]")?.value || "";
      try {
        await this.document?.defaultView?.navigator.clipboard?.writeText(code);
        this.notify("\u041A\u043E\u0434 \u0441\u043A\u043E\u043F\u0438\u0440\u043E\u0432\u0430\u043D.");
      } catch {
        this.notify("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u0441\u043A\u043E\u043F\u0438\u0440\u043E\u0432\u0430\u0442\u044C \u043A\u043E\u0434.");
      }
      return;
    }
    if (button.dataset.botAction === "refresh") await this.refresh(viewEpoch);
    if (button.dataset.botAction === "copy-token") {
      const token = this.root?.querySelector(".rim-bot-token-result")?.dataset.token;
      if (!token) return;
      try {
        await this.document?.defaultView?.navigator.clipboard?.writeText(token);
        this.notify("\u0422\u043E\u043A\u0435\u043D \u0441\u043A\u043E\u043F\u0438\u0440\u043E\u0432\u0430\u043D. \u0421\u043E\u0445\u0440\u0430\u043D\u0438 \u0435\u0433\u043E \u2014 \u043E\u043D \u0431\u043E\u043B\u044C\u0448\u0435 \u043D\u0435 \u0431\u0443\u0434\u0435\u0442 \u043F\u043E\u043A\u0430\u0437\u0430\u043D.");
      } catch {
        this.notify("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u0441\u043A\u043E\u043F\u0438\u0440\u043E\u0432\u0430\u0442\u044C \u0442\u043E\u043A\u0435\u043D.");
      }
    }
    if (button.dataset.botAction === "rotate") {
      if (!this.document?.defaultView?.confirm("\u0421\u0442\u0430\u0440\u044B\u0439 \u0442\u043E\u043A\u0435\u043D \u043D\u0435\u043C\u0435\u0434\u043B\u0435\u043D\u043D\u043E \u043F\u0435\u0440\u0435\u0441\u0442\u0430\u043D\u0435\u0442 \u0440\u0430\u0431\u043E\u0442\u0430\u0442\u044C. \u041F\u0440\u043E\u0434\u043E\u043B\u0436\u0438\u0442\u044C?")) return;
      button.disabled = true;
      try {
        const result = await this.#invoke({ action: "rotate_token", bot_id: button.dataset.botId });
        if (viewEpoch !== this.viewEpoch) {
          this.notify("\u0422\u043E\u043A\u0435\u043D \u0431\u044B\u043B \u0438\u0437\u043C\u0435\u043D\u0451\u043D, \u043D\u043E \u043E\u043A\u043D\u043E \u0431\u043E\u0442\u0430 \u0443\u0436\u0435 \u0437\u0430\u043A\u0440\u044B\u0442\u043E. \u041F\u0440\u0438 \u043D\u0435\u043E\u0431\u0445\u043E\u0434\u0438\u043C\u043E\u0441\u0442\u0438 \u0432\u044B\u043F\u043E\u043B\u043D\u0438 \u043F\u043E\u0432\u0442\u043E\u0440\u043D\u0443\u044E \u0440\u043E\u0442\u0430\u0446\u0438\u044E.");
          return;
        }
        const host = this.root?.querySelector(".rim-bot-token-result");
        if (!host) return;
        host.hidden = false;
        host.dataset.token = result.token;
        host.innerHTML = `<div class="token-head"><b>\u041D\u043E\u0432\u044B\u0439 \u0442\u043E\u043A\u0435\u043D \u0441\u043E\u0437\u0434\u0430\u043D</b><span>\u041F\u0440\u0435\u0434\u044B\u0434\u0443\u0449\u0438\u0439 \u0442\u043E\u043A\u0435\u043D \u043E\u0442\u043E\u0437\u0432\u0430\u043D</span></div><code>${esc(result.token)}</code><button type="button" data-bot-action="copy-token">\u041A\u043E\u043F\u0438\u0440\u043E\u0432\u0430\u0442\u044C \u0442\u043E\u043A\u0435\u043D</button><p>\u0421\u043E\u0445\u0440\u0430\u043D\u0438 \u0442\u043E\u043A\u0435\u043D \u0441\u0435\u0439\u0447\u0430\u0441. \u041F\u043E\u0432\u0442\u043E\u0440\u043D\u043E \u043F\u043E\u043A\u0430\u0437\u0430\u0442\u044C \u0435\u0433\u043E \u043D\u0435\u043B\u044C\u0437\u044F.</p>`;
        this.notify("\u0422\u043E\u043A\u0435\u043D \u0431\u043E\u0442\u0430 \u043E\u0431\u043D\u043E\u0432\u043B\u0451\u043D.");
      } catch (error) {
        if (viewEpoch === this.viewEpoch) this.notify("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u0441\u043C\u0435\u043D\u0438\u0442\u044C \u0442\u043E\u043A\u0435\u043D: " + (errorMessage(error) || ""));
      } finally {
        button.disabled = false;
      }
    }
    if (button.dataset.botAction === "revoke") {
      if (!this.document?.defaultView?.confirm("\u041E\u0442\u043A\u043B\u044E\u0447\u0438\u0442\u044C \u0431\u043E\u0442\u0430? \u0415\u0433\u043E \u0442\u043E\u043A\u0435\u043D \u043F\u0435\u0440\u0435\u0441\u0442\u0430\u043D\u0435\u0442 \u0440\u0430\u0431\u043E\u0442\u0430\u0442\u044C.")) return;
      button.disabled = true;
      try {
        await this.#invoke({ action: "revoke", bot_id: button.dataset.botId });
        if (viewEpoch !== this.viewEpoch) return;
        await this.refresh(viewEpoch);
        this.notify("\u0411\u043E\u0442 \u043E\u0442\u043A\u043B\u044E\u0447\u0451\u043D.");
      } catch (error) {
        button.disabled = false;
        if (viewEpoch === this.viewEpoch) this.notify("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u043E\u0442\u043A\u043B\u044E\u0447\u0438\u0442\u044C \u0431\u043E\u0442\u0430: " + (errorMessage(error) || ""));
      }
    }
  }
  dispose() {
    this.viewEpoch++;
    const pendingEditorTimer = this.editorTimer;
    this.editorTimer = null;
    if (pendingEditorTimer !== null) globalThis.clearTimeout(pendingEditorTimer);
    if (this.project && this.root?.querySelector?.("[data-bot-code-editor]")) void this.#saveEditor().catch((error) => this.logger?.warn?.("bot.editor.dispose_save_failed", { message: errorMessage(error) }));
    if (this.root) this.root.onchange = null;
    this.root?.removeEventListener("click", this.click);
    this.root?.removeEventListener("submit", this.submit);
    this.root?.removeEventListener("input", this.input);
    this.root = null;
  }
}
export {
  BotPlatformController,
  normalizeBotProjectPath
};
