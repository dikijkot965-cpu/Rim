import { escapeHtml } from "../core/html.js";
function errorMessage(error) {
  if (error instanceof Error) return error.message;
  if (typeof error === "object" && error !== null && "message" in error && typeof error.message === "string") return error.message;
  return String(error);
}
const QUICK_COMMANDS = [
  ["\u041C\u0435\u043D\u044E", "\u043C\u0435\u043D\u044E", "\u041A\u043E\u043C\u0430\u043D\u0434\u044B, \u0434\u043E\u0441\u0442\u0443\u043F\u043D\u044B\u0435 \u0432 \u044D\u0442\u043E\u0439 \u0433\u0440\u0443\u043F\u043F\u0435."],
  ["\u041F\u043E\u043C\u043E\u0449\u044C", "\u043F\u043E\u043C\u043E\u0449\u044C", "\u041A\u0440\u0430\u0442\u043A\u0430\u044F \u0441\u043F\u0440\u0430\u0432\u043A\u0430 \u043F\u043E \u0417\u043B\u044B\u0434\u0435."],
  ["\u0421\u0442\u0430\u0442\u0438\u0441\u0442\u0438\u043A\u0430", "\u0441\u0442\u0430\u0442\u0438\u0441\u0442\u0438\u043A\u0430", "\u0421\u0432\u043E\u0434\u043A\u0430 \u043F\u043E \u0443\u0447\u0430\u0441\u0442\u043D\u0438\u043A\u0430\u043C \u0438 \u043C\u043E\u0434\u0435\u0440\u0430\u0446\u0438\u0438."],
  ["\u041F\u0440\u0430\u0432\u0438\u043B\u0430", "\u043F\u0440\u0430\u0432\u0438\u043B\u0430", "\u041F\u043E\u043A\u0430\u0437\u044B\u0432\u0430\u0435\u0442 \u043F\u0440\u0430\u0432\u0438\u043B\u0430 \u0433\u0440\u0443\u043F\u043F\u044B."],
  ["\u0410\u0434\u043C\u0438\u043D\u0438\u0441\u0442\u0440\u0430\u0442\u043E\u0440\u044B", "\u0430\u0434\u043C\u0438\u043D\u044B", "\u0412\u043B\u0430\u0434\u0435\u043B\u0435\u0446 \u0438 \u0430\u0434\u043C\u0438\u043D\u0438\u0441\u0442\u0440\u0430\u0442\u043E\u0440\u044B \u0433\u0440\u0443\u043F\u043F\u044B."],
  ["\u041F\u0440\u0435\u0434\u0443\u043F\u0440\u0435\u0436\u0434\u0435\u043D\u0438\u044F", "\u043F\u0440\u0435\u0434\u0443\u043F\u0440\u0435\u0436\u0434\u0435\u043D\u0438\u044F", "\u0410\u043A\u0442\u0438\u0432\u043D\u044B\u0435 \u043F\u0440\u0435\u0434\u0443\u043F\u0440\u0435\u0436\u0434\u0435\u043D\u0438\u044F."],
  ["\u041A\u043E\u043C\u0430\u043D\u0434\u044B", "\u043A\u043E\u043C\u0430\u043D\u0434\u044B", "\u0421\u043F\u0438\u0441\u043E\u043A \u0434\u043E\u0441\u0442\u0443\u043F\u043D\u044B\u0445 \u043A\u043E\u043C\u0430\u043D\u0434."],
  ["\u0411\u0430\u043B\u0430\u043D\u0441", "\u0431\u0430\u043B\u0430\u043D\u0441", "\u0412\u0430\u0448\u0438 \u0432\u043D\u0443\u0442\u0440\u0435\u043D\u043D\u0438\u0435 \u0438\u0433\u0440\u043E\u0432\u044B\u0435 \u0436\u0435\u0442\u043E\u043D\u044B."],
  ["\u041F\u0440\u043E\u0432\u0435\u0440\u043A\u0430 \u0441\u0432\u044F\u0437\u0438", "\u043F\u0438\u043D\u0433", "\u041F\u0440\u043E\u0432\u0435\u0440\u044F\u0435\u0442, \u043E\u0442\u0432\u0435\u0447\u0430\u0435\u0442 \u043B\u0438 \u0417\u043B\u044B\u0434\u044F."],
  ["\u0418\u043D\u0444\u043E\u0440\u043C\u0430\u0446\u0438\u044F", "\u0438\u043D\u0444\u043E", "\u041D\u0430\u0437\u0432\u0430\u043D\u0438\u0435 \u0433\u0440\u0443\u043F\u043F\u044B \u0438 \u0447\u0438\u0441\u043B\u043E \u0443\u0447\u0430\u0441\u0442\u043D\u0438\u043A\u043E\u0432."]
];
const COMMAND_DESCRIPTIONS = Object.fromEntries(QUICK_COMMANDS.map(([label, command, description]) => [command, description]));
const field = (value, max, label) => {
  const text = String(value ?? "").trim();
  if (!text || text.length > max || /[\r\n|]/.test(text)) {
    throw new Error(label + ": \u0437\u0430\u043F\u043E\u043B\u043D\u0438\u0442\u0435 \u043F\u043E\u043B\u0435 (\u0434\u043E " + max + " \u0441\u0438\u043C\u0432\u043E\u043B\u043E\u0432), \u0431\u0435\u0437 \u043F\u0435\u0440\u0435\u043D\u043E\u0441\u043E\u0432 \u0441\u0442\u0440\u043E\u043A \u0438 \u0441\u0438\u043C\u0432\u043E\u043B\u0430 |.");
  }
  return text;
};
const RUSSIAN_COMMAND_ROOTS = /* @__PURE__ */ new Set([
  ...QUICK_COMMANDS.map(([, command]) => command),
  "\u0431\u0430\u043D",
  "\u0440\u0430\u0437\u0431\u0430\u043D",
  "\u043C\u0443\u0442",
  "\u0440\u0430\u0437\u043C\u0443\u0442",
  "\u043A\u0438\u043A",
  "\u0432\u0430\u0440\u043D",
  "\u043F\u0440\u0435\u0434\u0443\u043F\u0440\u0435\u0436\u0434\u0435\u043D\u0438\u0435",
  "\u0441\u043D\u044F\u0442\u044C\u043F\u0440\u0435\u0434\u0443\u043F\u0440\u0435\u0436\u0434\u0435\u043D\u0438\u044F",
  "\u043F\u0440\u043E\u0444\u0438\u043B\u044C",
  "\u0430\u043D\u043A\u0435\u0442\u0430",
  "\u043A\u0442\u043E",
  "\u043E\u043F\u0438\u0441\u0430\u043D\u0438\u0435",
  "\u0442\u0435\u0433",
  "\u043F\u0440\u0438\u0432\u0430\u0442\u043D\u043E\u0441\u0442\u044C",
  "\u0440\u0435\u043F\u0443\u0442\u0430\u0446\u0438\u044F",
  "\u043D\u0430\u0433\u0440\u0430\u0434\u044B",
  "\u0432\u044B\u0434\u0430\u0442\u044C\u043D\u0430\u0433\u0440\u0430\u0434\u0443",
  "\u0438\u043D\u0444\u043E",
  "\u0438\u043D\u0444\u043E\u0440\u043C\u0430\u0446\u0438\u044F",
  "\u0438\u0434",
  "\u0430\u0439\u0434\u0438",
  "\u0444\u0438\u043B\u044C\u0442\u0440",
  "\u043A\u043B\u0430\u043D",
  "\u0442\u0440\u0438\u0433\u0433\u0435\u0440",
  "\u0442\u0440\u0438\u0433\u0433\u0435\u0440\u044B",
  "\u0430\u043D\u0442\u0438\u0441\u043F\u0430\u043C",
  "\u0440\u0430\u043D\u0433",
  "\u0434\u043E\u043B\u0436\u043D\u043E\u0441\u0442\u044C",
  "\u0436\u0430\u043B\u043E\u0431\u0430",
  "\u0436\u0430\u043B\u043E\u0431\u044B",
  "\u043E\u043F\u0440\u043E\u0441",
  "\u0433\u043E\u043B\u043E\u0441",
  "\u0440\u0435\u0437\u0443\u043B\u044C\u0442\u0430\u0442\u044B",
  "\u0437\u0430\u043A\u0440\u044B\u0442\u044C\u043E\u043F\u0440\u043E\u0441",
  "\u0435\u0436\u0435\u0434\u043D\u0435\u0432\u043D\u043E",
  "\u0435\u0436\u0435\u0434\u043D\u0435\u0432\u043D\u0430\u044F",
  "\u043C\u0430\u0433\u0430\u0437\u0438\u043D",
  "\u043A\u0443\u043F\u0438\u0442\u044C",
  "\u0438\u043D\u0432\u0435\u043D\u0442\u0430\u0440\u044C",
  "\u0440\u044B\u043D\u043E\u043A",
  "\u043F\u0440\u043E\u0434\u0430\u0442\u044C",
  "\u043A\u0443\u043F\u0438\u0442\u044C\u043B\u043E\u0442",
  "\u043E\u0442\u043C\u0435\u043D\u0438\u0442\u044C\u043B\u043E\u0442",
  "\u0432\u0438\u043A\u0442\u043E\u0440\u0438\u043D\u0430",
  "\u043E\u0442\u0432\u0435\u0442",
  "\u0442\u043E\u043F",
  "\u043F\u0435\u0440\u0435\u0432\u043E\u0434",
  "\u043D\u0430\u0447\u0438\u0441\u043B\u0438\u0442\u044C",
  "\u0437\u0430\u043C\u0435\u0442\u043A\u0430",
  "\u0437\u0430\u043C\u0435\u0442\u043A\u0438",
  "\u0437\u0430\u043A\u043B\u0430\u0434\u043A\u0430",
  "\u0437\u0430\u043A\u043B\u0430\u0434\u043A\u0438",
  "\u0443\u0431\u0440\u0430\u0442\u044C\u0437\u0430\u043A\u043B\u0430\u0434\u043A\u0443",
  "\u043F\u0441\u0435\u0432\u0434\u043E\u043D\u0438\u043C",
  "\u043F\u0441\u0435\u0432\u0434\u043E\u043D\u0438\u043C\u044B",
  "\u043A\u043E\u043C\u0430\u043D\u0434\u0430",
  "\u0443\u0434\u0430\u043B\u0438\u0442\u044C\u043A\u043E\u043C\u0430\u043D\u0434\u0443",
  "\u043F\u0440\u0430\u0432\u0430\u043A\u043E\u043C\u0430\u043D\u0434",
  "\u043A\u0443\u0431\u0438\u043A",
  "\u0431\u0440\u043E\u0441\u044C",
  "\u0440\u0430\u043D\u0434\u043E\u043C",
  "\u0432\u044B\u0431\u0435\u0440\u0438",
  "\u0434\u0430\u0438\u043B\u0438\u043D\u0435\u0442",
  "\u043F\u0440\u043E\u0446\u0435\u043D\u0442",
  "\u043F\u0430\u0440\u0430",
  "\u043F\u0430\u0440\u0430\u0432\u0441\u0435\u043C",
  "\u0438\u0433\u0440\u044B",
  "\u0438\u0433\u0440\u044B\u0441\u0442\u0430\u0442\u0438\u0441\u0442\u0438\u043A\u0430",
  "\u0438\u0433\u0440\u044B\u0442\u043E\u043F",
  "\u0441\u043A\u0430\u0437\u0430\u0442\u044C",
  "\u0434\u0430\u0439\u043F\u044F\u0442\u044C",
  "\u043F\u044F\u0442\u044C",
  "\u0440\u0443\u043A\u043E\u043F\u043E\u0436\u0430\u0442\u0438\u0435",
  "\u043F\u043E\u0437\u0434\u0440\u0430\u0432\u044C",
  "\u043F\u043E\u0445\u0432\u0430\u043B\u0438",
  "\u0438\u0437\u0432\u0438\u043D\u0438\u0441\u044C",
  "\u043E\u0431\u043D\u0438\u043C\u0438",
  "\u043F\u043E\u0433\u043B\u0430\u0434\u044C",
  "\u0447\u0430\u0439",
  "\u043F\u0440\u0438\u0432\u0435\u0442\u0441\u0442\u0432\u0438\u0435",
  "\u0443\u0441\u0442\u0430\u043D\u043E\u0432\u0438\u0442\u044C\u043F\u0440\u0430\u0432\u0438\u043B\u0430",
  "\u043F\u043E\u043C\u043E\u0433\u0438",
  "\u0437\u043B\u044B\u0434\u044F",
  "\u0432\u043E\u0437\u043C\u043E\u0436\u043D\u043E\u0441\u0442\u0438",
  "\u0430\u0434\u043C\u0438\u043D\u0438\u0441\u0442\u0440\u0430\u0442\u043E\u0440\u044B",
  "\u043F\u0440\u0435\u0434\u0443\u043F\u0440\u0435\u0434\u0438",
  "\u043C\u043E\u0439",
  "\u043C\u043E\u044F",
  "\u0444\u0438\u043B\u044C\u0442\u0440\u044B",
  "\u043A\u043B\u0430\u043D\u044B",
  "\u043D\u0430\u043F\u043E\u043C\u0438\u043D\u0430\u043D\u0438\u0435",
  "\u043D\u0430\u043F\u043E\u043C\u043D\u0438"
]);
function isZladenCommandText(value) {
  const text = String(value ?? "").trim();
  if (!text || text.length > 1e3 || /[\\\r\n\u0000-\u001F]/.test(text)) return false;
  if (/^[/!.][^\s]+(?:\s|$)/i.test(text)) return true;
  const root = text.split(/\s+/, 1)[0].toLowerCase();
  return RUSSIAN_COMMAND_ROOTS.has(root);
}
function buildZladenTriggerCommand({ name, matchType, matchValue, actionType, actionValue }) {
  const triggerName = field(name, 80, "\u041D\u0430\u0437\u0432\u0430\u043D\u0438\u0435 \u0442\u0440\u0438\u0433\u0433\u0435\u0440\u0430");
  const value = field(matchValue, 160, "\u0424\u0440\u0430\u0437\u0430-\u0442\u0440\u0438\u0433\u0433\u0435\u0440");
  if (value.length < 2) throw new Error("\u0424\u0440\u0430\u0437\u0430-\u0442\u0440\u0438\u0433\u0433\u0435\u0440 \u0434\u043E\u043B\u0436\u043D\u0430 \u0441\u043E\u0434\u0435\u0440\u0436\u0430\u0442\u044C \u043C\u0438\u043D\u0438\u043C\u0443\u043C \u0434\u0432\u0430 \u0441\u0438\u043C\u0432\u043E\u043B\u0430.");
  if (!["contains", "starts_with", "equals"].includes(matchType)) throw new Error("\u041D\u0435\u0438\u0437\u0432\u0435\u0441\u0442\u043D\u044B\u0439 \u0442\u0438\u043F \u0441\u043E\u0432\u043F\u0430\u0434\u0435\u043D\u0438\u044F.");
  let action;
  if (actionType === "reply") action = "reply:" + field(actionValue, 1e3, "\u041E\u0442\u0432\u0435\u0442 \u0442\u0440\u0438\u0433\u0433\u0435\u0440\u0430");
  else if (actionType === "grant") {
    const rawPoints = String(actionValue ?? "").trim();
    const points = Number(rawPoints);
    if (!/^\d+$/.test(rawPoints) || !Number.isInteger(points) || points < 1 || points > 1e3) {
      throw new Error("\u041D\u0430\u0433\u0440\u0430\u0434\u0430 \u0434\u043E\u043B\u0436\u043D\u0430 \u0431\u044B\u0442\u044C \u043E\u0442 1 \u0434\u043E 1000 \u0436\u0435\u0442\u043E\u043D\u043E\u0432.");
    }
    action = "grant:" + points;
  } else throw new Error("\u041D\u0435\u0438\u0437\u0432\u0435\u0441\u0442\u043D\u043E\u0435 \u0434\u0435\u0439\u0441\u0442\u0432\u0438\u0435 \u0442\u0440\u0438\u0433\u0433\u0435\u0440\u0430.");
  return "\u0442\u0440\u0438\u0433\u0433\u0435\u0440 \u0434\u043E\u0431\u0430\u0432\u0438\u0442\u044C " + triggerName + " | " + matchType + ":" + value + " | " + action;
}
function buildZladenJoinTriggerCommand({ name, text }) {
  return "\u0442\u0440\u0438\u0433\u0433\u0435\u0440 \u043F\u0440\u0438\u0432\u0435\u0442\u0441\u0442\u0432\u0438\u0435 " + field(name, 80, "\u041D\u0430\u0437\u0432\u0430\u043D\u0438\u0435 \u0442\u0440\u0438\u0433\u0433\u0435\u0440\u0430") + " | reply:" + field(text, 1e3, "\u041F\u0440\u0438\u0432\u0435\u0442\u0441\u0442\u0432\u0438\u0435");
}
class ZladenGroupConsoleController {
  client;
  getUser;
  zladenService;
  notify;
  document;
  window;
  logger;
  group = null;
  root = null;
  connecting = false;
  generation = 0;
  onClick;
  onSubmit;
  constructor({ client, getUser, zladenService = null, notify = () => {
  }, documentRef = globalThis.document, windowRef = globalThis.window, logger = null } = {}) {
    this.client = client;
    this.getUser = getUser;
    this.zladenService = zladenService;
    this.notify = notify;
    this.document = documentRef;
    this.window = windowRef;
    this.logger = logger;
    this.onClick = (event) => {
      void this.#click(event).catch((error) => {
        this.logger?.warn?.("zladen.console.click_failed", { message: errorMessage(error) });
        this.#say("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u0432\u044B\u043F\u043E\u043B\u043D\u0438\u0442\u044C \u0434\u0435\u0439\u0441\u0442\u0432\u0438\u0435 \u0417\u043B\u044B\u0434\u0438. \u041F\u043E\u043F\u0440\u043E\u0431\u0443\u0439\u0442\u0435 \u0435\u0449\u0451 \u0440\u0430\u0437.");
      });
    };
    this.onSubmit = (event) => {
      void this.#submit(event).catch((error) => {
        this.logger?.warn?.("zladen.console.submit_failed", { message: errorMessage(error) });
        this.#say("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u0441\u043E\u0445\u0440\u0430\u043D\u0438\u0442\u044C \u043A\u043E\u043C\u0430\u043D\u0434\u0443 \u0417\u043B\u044B\u0434\u0438. \u041F\u0440\u043E\u0432\u0435\u0440\u044C\u0442\u0435 \u0441\u043E\u0435\u0434\u0438\u043D\u0435\u043D\u0438\u0435 \u0438 \u043F\u043E\u0432\u0442\u043E\u0440\u0438\u0442\u0435 \u043F\u043E\u043F\u044B\u0442\u043A\u0443.");
      });
    };
  }
  async open(conversationId) {
    this.dispose();
    const generation = this.generation;
    const user = this.getUser?.();
    if (!user?.id) return this.#say("\u0414\u043B\u044F \u0443\u043F\u0440\u0430\u0432\u043B\u0435\u043D\u0438\u044F \u0417\u043B\u044B\u0434\u0435\u0439 \u0432\u043E\u0439\u0434\u0438\u0442\u0435 \u0432 \u0420\u0418\u041C.");
    const result = await this.client.from("conversations").select("id,type,title,created_by,e2e_mode,is_secret").eq("id", conversationId).maybeSingle();
    if (generation !== this.generation) return false;
    const group = result.data;
    if (result.error || !group || group.type !== "group") return this.#say("\u0413\u0440\u0443\u043F\u043F\u0430 \u043D\u0435 \u043D\u0430\u0439\u0434\u0435\u043D\u0430.");
    if (["required", "pending"].includes(group.e2e_mode) || group.is_secret === true) {
      return this.#say("\u0417\u043B\u044B\u0434\u044F \u043E\u0442\u043A\u043B\u044E\u0447\u0451\u043D \u0432 \u0437\u0430\u0449\u0438\u0449\u0451\u043D\u043D\u044B\u0445 \u0431\u0435\u0441\u0435\u0434\u0430\u0445 E2E. \u0414\u043E\u0431\u0430\u0432\u043B\u0435\u043D\u0438\u0435 \u0438 \u043A\u043E\u043C\u0430\u043D\u0434\u044B \u043D\u0435\u0434\u043E\u0441\u0442\u0443\u043F\u043D\u044B.");
    }
    const member = await this.client.from("conversation_members").select("role").eq("conversation_id", conversationId).eq("user_id", user.id).maybeSingle();
    if (generation !== this.generation) return false;
    if (member.error || !member.data && String(group.created_by) !== String(user.id)) {
      return this.#say("\u0412\u044B \u043D\u0435 \u0441\u043E\u0441\u0442\u043E\u0438\u0442\u0435 \u0432 \u044D\u0442\u043E\u0439 \u0433\u0440\u0443\u043F\u043F\u0435.");
    }
    if (String(group.created_by) !== String(user.id) && !["owner", "admin"].includes(member.data?.role)) {
      return this.#say("\u041F\u043E\u0434\u043A\u043B\u044E\u0447\u0430\u0442\u044C \u0431\u043E\u0442\u0430 \u0438 \u0443\u043F\u0440\u0430\u0432\u043B\u044F\u0442\u044C \u0438\u043C \u043C\u043E\u0433\u0443\u0442 \u0432\u043B\u0430\u0434\u0435\u043B\u0435\u0446 \u0438 \u0430\u0434\u043C\u0438\u043D\u0438\u0441\u0442\u0440\u0430\u0442\u043E\u0440\u044B \u0433\u0440\u0443\u043F\u043F\u044B.");
    }
    this.group = group;
    const botJoined = await this.#isBotMember(conversationId);
    if (generation !== this.generation) return false;
    this.window?.showModal?.(this.#html(group, botJoined));
    this.root = this.document?.querySelector?.("[data-rim-zladen-console]");
    this.root?.addEventListener?.("click", this.onClick);
    this.root?.addEventListener?.("submit", this.onSubmit);
    void this.#refreshAnalytics(conversationId, generation);
    return true;
  }
  async #isBotMember(conversationId) {
    try {
      const profile = await this.zladenService?.getPublicProfile?.();
      const username = profile?.value?.username;
      if (!profile?.ok || !username) return false;
      const bot = await this.client.from("profiles").select("id").eq("username", username).maybeSingle();
      if (bot.error || !bot.data?.id) return false;
      const membership = await this.client.from("conversation_members").select("user_id").eq("conversation_id", conversationId).eq("user_id", bot.data.id).maybeSingle();
      return !!membership.data;
    } catch (error) {
      this.logger?.warn?.("zladen.console.bot_check_failed", { message: errorMessage(error) });
      return false;
    }
  }
  #html(group, botJoined) {
    const title = escapeHtml(group.title || "\u0413\u0440\u0443\u043F\u043F\u0430");
    const status = botJoined ? '<div class="rim-zc-status is-ready"><span class="rim-zc-status-dot"></span><div><b>\u0417\u043B\u044B\u0434\u044F \u043F\u043E\u0434\u043A\u043B\u044E\u0447\u0451\u043D</b><small>\u041A\u043E\u043C\u0430\u043D\u0434\u044B \u0438 \u043F\u0440\u0430\u0432\u0430 \u043F\u0440\u043E\u0432\u0435\u0440\u044F\u044E\u0442\u0441\u044F \u0441\u0435\u0440\u0432\u0435\u0440\u043E\u043C.</small></div></div>' : '<div class="rim-zc-status is-pending"><span class="rim-zc-status-dot"></span><div><b>\u0417\u043B\u044B\u0434\u044F \u043F\u043E\u043A\u0430 \u043D\u0435 \u0432 \u0433\u0440\u0443\u043F\u043F\u0435</b><small>\u041F\u043E\u0434\u043A\u043B\u044E\u0447\u0435\u043D\u0438\u0435 \u0437\u0430\u0439\u043C\u0451\u0442 \u043E\u0434\u0438\u043D \u0448\u0430\u0433. \u041F\u0440\u0430\u0432\u0430 \u043C\u043E\u0434\u0435\u0440\u0430\u0442\u043E\u0440\u0430 \u0430\u0432\u0442\u043E\u043C\u0430\u0442\u0438\u0447\u0435\u0441\u043A\u0438 \u043D\u0435 \u0432\u044B\u0434\u0430\u044E\u0442\u0441\u044F.</small></div></div>';
    const connect = botJoined ? "" : '<section class="rim-zc-onboarding"><div class="rim-zc-step"><span>1</span><div><b>\u0414\u043E\u0431\u0430\u0432\u044C\u0442\u0435 \u0417\u043B\u044B\u0434\u044E</b><small>\u0421\u0438\u0441\u0442\u0435\u043C\u043D\u044B\u0439 \u0431\u043E\u0442 \u043F\u043E\u044F\u0432\u0438\u0442\u0441\u044F \u0432 \u0441\u043F\u0438\u0441\u043A\u0435 \u0443\u0447\u0430\u0441\u0442\u043D\u0438\u043A\u043E\u0432 \u0433\u0440\u0443\u043F\u043F\u044B.</small></div></div><div class="rim-zc-step"><span>2</span><div><b>\u041F\u0440\u043E\u0432\u0435\u0440\u044C\u0442\u0435 \u043F\u0440\u0438\u0432\u0435\u0442\u0441\u0442\u0432\u0438\u0435</b><small>\u0417\u043B\u044B\u0434\u044F \u043E\u0442\u043F\u0440\u0430\u0432\u0438\u0442 \u043E\u0442\u0434\u0435\u043B\u044C\u043D\u043E\u0435 \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0435 \u043E \u043F\u043E\u0434\u043A\u043B\u044E\u0447\u0435\u043D\u0438\u0438.</small></div></div><div class="rim-zc-step"><span>3</span><div><b>\u041E\u0442\u043F\u0440\u0430\u0432\u044C\u0442\u0435 \xAB\u043C\u0435\u043D\u044E\xBB</b><small>\u0411\u043E\u0442 \u043F\u043E\u043A\u0430\u0436\u0435\u0442 \u0434\u043E\u0441\u0442\u0443\u043F\u043D\u044B\u0435 \u043A\u043E\u043C\u0430\u043D\u0434\u044B.</small></div></div><button class="rim-zc-primary" type="button" data-zc="connect">\u041F\u043E\u0434\u043A\u043B\u044E\u0447\u0438\u0442\u044C \u0417\u043B\u044B\u0434\u044E \u043A \u0433\u0440\u0443\u043F\u043F\u0435</button></section>';
    const commandDisabled = botJoined ? "" : " disabled";
    const buttons = QUICK_COMMANDS.map(
      ([label, command, description]) => '<button type="button" data-zc="preset" data-command="' + escapeHtml(command) + '"' + commandDisabled + '><span class="rim-zc-command-icon" aria-hidden="true">\u203A</span><span class="rim-zc-command-copy"><b>' + escapeHtml(label) + "</b><small>" + escapeHtml(description) + "</small></span><code>" + escapeHtml(command) + "</code></button>"
    ).join("");
    const filterDisabled = botJoined ? "" : " disabled";
    const filterButtons = [
      ["\u0424\u0438\u043B\u044C\u0442\u0440\u044B: \u0441\u043E\u0441\u0442\u043E\u044F\u043D\u0438\u0435", "\u0444\u0438\u043B\u044C\u0442\u0440 \u0441\u0442\u0430\u0442\u0443\u0441"],
      ["\u0417\u0430\u043F\u0440\u0435\u0442\u0438\u0442\u044C \u0441\u0441\u044B\u043B\u043A\u0438", "\u0444\u0438\u043B\u044C\u0442\u0440 \u0441\u0441\u044B\u043B\u043A\u0438 \u0432\u043A\u043B"],
      ["\u0420\u0430\u0437\u0440\u0435\u0448\u0438\u0442\u044C \u0441\u0441\u044B\u043B\u043A\u0438", "\u0444\u0438\u043B\u044C\u0442\u0440 \u0441\u0441\u044B\u043B\u043A\u0438 \u0432\u044B\u043A\u043B"],
      ["\u0421\u043F\u0438\u0441\u043E\u043A \u0444\u0438\u043B\u044C\u0442\u0440\u043E\u0432", "\u0444\u0438\u043B\u044C\u0442\u0440 \u0441\u043B\u043E\u0432\u0430"]
    ].map(
      ([label, command]) => '<button type="button" data-zc="preset" data-command="' + escapeHtml(command) + '"' + filterDisabled + '><span class="rim-zc-command-icon" aria-hidden="true">\u203A</span><span class="rim-zc-command-copy"><b>' + escapeHtml(label) + "</b><small>\u041D\u0430\u0441\u0442\u0440\u043E\u0439\u043A\u0430 \u0441\u0435\u0440\u0432\u0435\u0440\u043D\u043E\u0433\u043E \u0444\u0438\u043B\u044C\u0442\u0440\u0430 \u0433\u0440\u0443\u043F\u043F\u044B</small></span></button>"
    ).join("");
    return '<section class="rim-zladen-console" data-rim-zladen-console role="dialog" aria-modal="true" aria-labelledby="rim-zc-title"><style>.rim-zladen-console{max-height:min(88dvh,900px);overflow:auto;padding:clamp(14px,3vw,24px);color:var(--text);background:var(--panel);border:1px solid var(--border);border-radius:20px;box-sizing:border-box}.rim-zc-head{display:flex;align-items:flex-start;gap:14px;margin-bottom:18px}.rim-zc-brand{display:grid;place-items:center;flex:0 0 52px;width:52px;height:52px;border-radius:16px;background:linear-gradient(145deg,var(--gold),var(--gold2));color:#21190c;font-size:26px;font-weight:900}.rim-zc-head-copy{flex:1;min-width:0}.rim-zc-kicker{font-size:10px;letter-spacing:.16em;color:var(--gold);font-weight:800}.rim-zc-head h2{margin:4px 0;font-size:clamp(20px,4vw,27px)}.rim-zc-head p{margin:0;color:var(--muted);overflow-wrap:anywhere}.rim-zc-close{border:1px solid var(--border);border-radius:11px;background:var(--panel2);color:inherit;padding:9px 12px}.rim-zc-status{display:flex;gap:11px;align-items:center;padding:13px;border:1px solid var(--border);border-radius:14px;background:var(--panel2);margin:14px 0}.rim-zc-status b,.rim-zc-status small{display:block}.rim-zc-status small{margin-top:3px;color:var(--muted);line-height:1.4}.rim-zc-status-dot{width:10px;height:10px;border-radius:50%;background:#c58a36;flex:none}.rim-zc-status.is-ready .rim-zc-status-dot{background:#399b70}.rim-zc-onboarding,.rim-zc-card{padding:16px;margin:12px 0;border:1px solid var(--border);border-radius:16px;background:var(--panel2)}.rim-zc-step{display:flex;gap:11px;align-items:flex-start;margin:5px 0 15px}.rim-zc-step>span{display:grid;place-items:center;flex:none;width:26px;height:26px;border-radius:9px;background:var(--surface);color:var(--gold);font-weight:800}.rim-zc-step b,.rim-zc-step small{display:block}.rim-zc-step small{color:var(--muted);margin-top:3px;line-height:1.4}.rim-zc-primary,.rim-zc-form button{width:100%;padding:12px 15px;border:0;border-radius:12px;background:var(--gold);color:#21190c;font-weight:800}.rim-zc-primary:disabled{opacity:.55}.rim-zc-section-head{display:flex;justify-content:space-between;align-items:baseline;gap:10px;margin-bottom:12px}.rim-zc-section-head h3{margin:0;font-size:16px}.rim-zc-section-head small{color:var(--muted)}.rim-zc-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}.rim-zc-grid button{display:flex;align-items:center;gap:9px;min-width:0;text-align:left;padding:11px;border:1px solid var(--border);border-radius:12px;background:var(--panel);color:inherit}.rim-zc-grid button:disabled{opacity:.5}.rim-zc-command-icon{display:grid;place-items:center;flex:none;width:27px;height:27px;border-radius:9px;background:var(--surface);color:var(--gold);font-size:20px}.rim-zc-command-copy{flex:1;min-width:0}.rim-zc-command-copy b,.rim-zc-command-copy small{display:block}.rim-zc-command-copy small{margin-top:3px;color:var(--muted);font-size:11px;line-height:1.3}.rim-zc-grid code{font-size:11px;color:var(--gold);white-space:nowrap}.rim-zc-form{display:grid;gap:9px}.rim-zc-form input,.rim-zc-form select,.rim-zc-form textarea{width:100%;box-sizing:border-box;padding:11px;border:1px solid var(--border);border-radius:11px;background:var(--bg);color:inherit}.rim-zc-form textarea{min-height:76px;resize:vertical}.rim-zc-note{font-size:12px;color:var(--muted);line-height:1.5;margin:9px 0 0}.rim-zc-command-help{padding:12px;border-radius:12px;background:var(--panel);font-size:13px;line-height:1.65;overflow-wrap:anywhere}.rim-zc-command-help code{color:var(--gold)}.rim-zc-analytics-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}.rim-zc-analytics-stat{padding:10px;border:1px solid var(--border);border-radius:12px;background:var(--panel)}.rim-zc-analytics-stat b{display:block;font-size:20px;font-variant-numeric:tabular-nums}.rim-zc-analytics-stat small{display:block;margin-top:3px;color:var(--muted);font-size:11px}.rim-zc-analytics-list{display:grid;gap:7px;margin-top:12px}.rim-zc-analytics-row{display:flex;justify-content:space-between;align-items:flex-start;gap:12px;padding:8px 0;border-bottom:1px solid var(--border)}.rim-zc-analytics-row:last-child{border-bottom:0}.rim-zc-analytics-row b{font-size:12px}.rim-zc-analytics-row small{display:block;color:var(--muted);font-size:11px;margin-top:3px}@media(max-width:520px){.rim-zc-analytics-grid{grid-template-columns:repeat(2,minmax(0,1fr))}.rim-zc-grid{grid-template-columns:1fr}.rim-zc-grid button{padding:12px}.rim-zc-grid code{margin-left:auto}.rim-zladen-console{border-radius:16px}}</style><header class="rim-zc-head"><div class="rim-zc-brand" aria-hidden="true">\u0417</div><div class="rim-zc-head-copy"><div class="rim-zc-kicker">RIM \xB7 \u0421\u0418\u0421\u0422\u0415\u041C\u041D\u042B\u0419 \u041F\u041E\u041C\u041E\u0429\u041D\u0418\u041A</div><h2 id="rim-zc-title">\u0417\u043B\u044B\u0434\u044F \u0432 \u0433\u0440\u0443\u043F\u043F\u0435</h2><p>' + title + '</p></div><button class="rim-zc-close" type="button" data-zc="close" aria-label="\u0417\u0430\u043A\u0440\u044B\u0442\u044C">\u2715</button></header>' + status + connect + '<section class="rim-zc-card" data-zc-analytics><div class="rim-zc-section-head"><h3>\u0410\u043D\u0430\u043B\u0438\u0442\u0438\u043A\u0430 \u0433\u0440\u0443\u043F\u043F\u044B</h3><small>\u0417\u0430 \u0432\u0441\u0451 \u0432\u0440\u0435\u043C\u044F</small></div><p class="rim-zc-note">\u0417\u0430\u0433\u0440\u0443\u0436\u0430\u0435\u043C \u0441\u0432\u043E\u0434\u043A\u0443\u2026</p></section><section class="rim-zc-card"><div class="rim-zc-section-head"><h3>\u0411\u044B\u0441\u0442\u0440\u044B\u0435 \u043A\u043E\u043C\u0430\u043D\u0434\u044B</h3><small>\u0420\u0443\u0441\u0441\u043A\u0438\u0439 \u0432\u0432\u043E\u0434</small></div><div class="rim-zc-grid">' + buttons + '</div><p class="rim-zc-note">\u041E\u0442\u0432\u0435\u0442\u044B \u0417\u043B\u044B\u0434\u0438 \u043E\u0442\u043F\u0440\u0430\u0432\u043B\u044F\u044E\u0442\u0441\u044F \u043E\u0442\u0434\u0435\u043B\u044C\u043D\u044B\u043C\u0438 \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u044F\u043C\u0438 \u0438 \u043F\u0440\u0438\u0432\u044F\u0437\u044B\u0432\u0430\u044E\u0442\u0441\u044F \u043A \u0438\u0441\u0445\u043E\u0434\u043D\u043E\u0439 \u043A\u043E\u043C\u0430\u043D\u0434\u0435. \u0412 E2E-\u0437\u0430\u0449\u0438\u0449\u0451\u043D\u043D\u044B\u0445 \u0431\u0435\u0441\u0435\u0434\u0430\u0445 \u0431\u043E\u0442 \u043D\u0435 \u0440\u0430\u0431\u043E\u0442\u0430\u0435\u0442.</p></section><section class="rim-zc-card"><div class="rim-zc-section-head"><h3>\u041C\u043E\u0434\u0435\u0440\u0430\u0446\u0438\u044F</h3><small>\u0422\u043E\u043B\u044C\u043A\u043E \u0434\u043B\u044F \u0430\u0434\u043C\u0438\u043D\u0438\u0441\u0442\u0440\u0430\u0442\u043E\u0440\u043E\u0432</small></div><div class="rim-zc-command-help"><code>\u0431\u0430\u043D @username \u043F\u0440\u0438\u0447\u0438\u043D\u0430</code><br><code>\u0440\u0430\u0437\u0431\u0430\u043D @username</code><br><code>\u043C\u0443\u0442 @username 10 \u043F\u0440\u0438\u0447\u0438\u043D\u0430</code><br><code>\u0440\u0430\u0437\u043C\u0443\u0442 @username</code><br><code>\u043A\u0438\u043A @username</code><br><code>\u0432\u0430\u0440\u043D @username \u043F\u0440\u0438\u0447\u0438\u043D\u0430</code><br><code>\u043F\u0440\u0435\u0434\u0443\u043F\u0440\u0435\u0436\u0434\u0435\u043D\u0438\u044F @username</code></div><p class="rim-zc-note">\u041A\u043E\u043C\u0430\u043D\u0434\u044B \u043D\u0435 \u0434\u0430\u044E\u0442 \u0417\u043B\u044B\u0434\u0435 \u0434\u043E\u043F\u043E\u043B\u043D\u0438\u0442\u0435\u043B\u044C\u043D\u044B\u0445 \u043F\u0440\u0430\u0432: \u043E\u043D \u0438\u0441\u043F\u043E\u043B\u044C\u0437\u0443\u0435\u0442 \u0442\u043E\u043B\u044C\u043A\u043E \u043F\u043E\u043B\u043D\u043E\u043C\u043E\u0447\u0438\u044F, \u043F\u0440\u043E\u0432\u0435\u0440\u0435\u043D\u043D\u044B\u0435 \u043D\u0430 \u0441\u0435\u0440\u0432\u0435\u0440\u0435.</p></section><section class="rim-zc-card"><div class="rim-zc-section-head"><h3>\u0424\u0438\u043B\u044C\u0442\u0440\u044B: \u0441\u043E\u0441\u0442\u043E\u044F\u043D\u0438\u0435</h3><small>\u041D\u0430\u0441\u0442\u0440\u043E\u0439\u043A\u0438 \u043E\u0431\u044B\u0447\u043D\u043E\u0439 \u0433\u0440\u0443\u043F\u043F\u044B</small></div><div class="rim-zc-grid">' + filterButtons + '</div><form class="rim-zc-form" data-zcf="filter-word"><select name="action"' + filterDisabled + '><option value="add">\u0414\u043E\u0431\u0430\u0432\u0438\u0442\u044C \u0437\u0430\u043F\u0440\u0435\u0449\u0451\u043D\u043D\u0443\u044E \u0444\u0440\u0430\u0437\u0443</option><option value="del">\u0423\u0434\u0430\u043B\u0438\u0442\u044C \u0444\u0440\u0430\u0437\u0443</option></select><input name="term" required minlength="2" maxlength="64" placeholder="\u0424\u0440\u0430\u0437\u0430, 2\u201364 \u0441\u0438\u043C\u0432\u043E\u043B\u0430"' + filterDisabled + '><button type="submit"' + filterDisabled + '>\u0421\u043E\u0445\u0440\u0430\u043D\u0438\u0442\u044C \u0444\u0440\u0430\u0437\u0443</button></form><p class="rim-zc-note">\u0414\u043E 50 \u0444\u0440\u0430\u0437. \u0424\u0438\u043B\u044C\u0442\u0440\u044B \u0440\u0430\u0431\u043E\u0442\u0430\u044E\u0442 \u043D\u0430 \u0441\u0435\u0440\u0432\u0435\u0440\u0435, \u043D\u0435 \u043F\u0440\u0438\u043C\u0435\u043D\u044F\u044E\u0442\u0441\u044F \u043A E2E-\u0431\u0435\u0441\u0435\u0434\u0430\u043C \u0438 \u043D\u0435 \u0431\u043B\u043E\u043A\u0438\u0440\u0443\u044E\u0442 \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u044F \u0432\u043B\u0430\u0434\u0435\u043B\u044C\u0446\u0430 \u0438 \u0430\u0434\u043C\u0438\u043D\u0438\u0441\u0442\u0440\u0430\u0442\u043E\u0440\u043E\u0432.</p></section><section class="rim-zc-card"><div class="rim-zc-section-head"><h3>\u0410\u0432\u0442\u043E\u043C\u0430\u0442\u0438\u0437\u0430\u0446\u0438\u044F</h3><small>\u0414\u043B\u044F \u0430\u0434\u043C\u0438\u043D\u0438\u0441\u0442\u0440\u0430\u0442\u043E\u0440\u043E\u0432</small></div><form class="rim-zc-form" data-zcf="trigger"><input name="name" required maxlength="80" placeholder="\u041D\u0430\u0437\u0432\u0430\u043D\u0438\u0435 \u0442\u0440\u0438\u0433\u0433\u0435\u0440\u0430"><select name="matchType"><option value="contains">\u0421\u043E\u0434\u0435\u0440\u0436\u0438\u0442 \u0444\u0440\u0430\u0437\u0443</option><option value="starts_with">\u041D\u0430\u0447\u0438\u043D\u0430\u0435\u0442\u0441\u044F \u0441</option><option value="equals">\u041F\u043E\u043B\u043D\u043E\u0435 \u0441\u043E\u0432\u043F\u0430\u0434\u0435\u043D\u0438\u0435</option></select><input name="matchValue" required maxlength="160" placeholder="\u0424\u0440\u0430\u0437\u0430-\u0442\u0440\u0438\u0433\u0433\u0435\u0440"><select name="actionType"><option value="reply">\u041E\u0442\u0432\u0435\u0442\u0438\u0442\u044C \u0442\u0435\u043A\u0441\u0442\u043E\u043C</option><option value="grant">\u041D\u0430\u0447\u0438\u0441\u043B\u0438\u0442\u044C \u0432\u043D\u0443\u0442\u0440\u0435\u043D\u043D\u0438\u0435 \u0436\u0435\u0442\u043E\u043D\u044B</option></select><textarea name="actionValue" required maxlength="1000" placeholder="\u0422\u0435\u043A\u0441\u0442 \u043E\u0442\u0432\u0435\u0442\u0430 \u0438\u043B\u0438 \u043A\u043E\u043B\u0438\u0447\u0435\u0441\u0442\u0432\u043E \u0436\u0435\u0442\u043E\u043D\u043E\u0432 1\u20131000"></textarea><button type="submit">\u0421\u043E\u0437\u0434\u0430\u0442\u044C \u0442\u0440\u0438\u0433\u0433\u0435\u0440</button></form></section><section class="rim-zc-card"><div class="rim-zc-section-head"><h3>\u041F\u0440\u0438\u0432\u0435\u0442\u0441\u0442\u0432\u0438\u0435 \u0443\u0447\u0430\u0441\u0442\u043D\u0438\u043A\u043E\u0432</h3></div><form class="rim-zc-form" data-zcf="join"><input name="name" required maxlength="80" placeholder="\u041D\u0430\u0437\u0432\u0430\u043D\u0438\u0435 \u043F\u0440\u0438\u0432\u0435\u0442\u0441\u0442\u0432\u0438\u044F"' + commandDisabled + '><textarea name="text" required maxlength="1000" placeholder="\u0422\u0435\u043A\u0441\u0442 \u043F\u0440\u0438\u0432\u0435\u0442\u0441\u0442\u0432\u0438\u044F"' + commandDisabled + '></textarea><button type="submit"' + commandDisabled + '>\u0421\u043E\u0437\u0434\u0430\u0442\u044C \u043F\u0440\u0438\u0432\u0435\u0442\u0441\u0442\u0432\u0438\u0435</button></form></section><section class="rim-zc-card"><div class="rim-zc-section-head"><h3>\u0421\u0432\u043E\u044F \u043A\u043E\u043C\u0430\u043D\u0434\u0430</h3></div><form class="rim-zc-form" data-zcf="command"><input name="command" required maxlength="1000" placeholder="\u041D\u0430\u043F\u0440\u0438\u043C\u0435\u0440: \u043C\u0435\u043D\u044E \u0438\u043B\u0438 \u0442\u0440\u0438\u0433\u0433\u0435\u0440 \u0441\u043F\u0438\u0441\u043E\u043A"' + commandDisabled + '><button type="submit"' + commandDisabled + '>\u041E\u0442\u043F\u0440\u0430\u0432\u0438\u0442\u044C \u043A\u043E\u043C\u0430\u043D\u0434\u0443</button></form><p class="rim-zc-note">\u041F\u043E\u0434\u0434\u0435\u0440\u0436\u0438\u0432\u0430\u044E\u0442\u0441\u044F \u0440\u0443\u0441\u0441\u043A\u0438\u0435 \u043A\u043E\u043C\u0430\u043D\u0434\u044B \u0438 \u043F\u0440\u0435\u0436\u043D\u0438\u0439 \u0444\u043E\u0440\u043C\u0430\u0442 \u0441\u043E \u0441\u043B\u0435\u0448\u0435\u043C. \u0416\u0435\u0442\u043E\u043D\u044B \u2014 \u0432\u043D\u0443\u0442\u0440\u0435\u043D\u043D\u044F\u044F \u0438\u0433\u0440\u043E\u0432\u0430\u044F \u0435\u0434\u0438\u043D\u0438\u0446\u0430.</p></section></section>';
  }
  async #refreshAnalytics(conversationId, generation = this.generation) {
    const target = this.root?.querySelector?.("[data-zc-analytics]");
    if (!target || !this.client?.rpc) return;
    try {
      const result = await this.client.rpc("rim_zladen_get_group_analytics", {
        p_conversation_id: conversationId
      });
      if (result.error) throw result.error;
      if (generation !== this.generation || String(this.group?.id) !== String(conversationId)) return;
      const currentTarget = this.root?.querySelector?.("[data-zc-analytics]");
      if (currentTarget !== target) return;
      const stats = result.data || {};
      const number = (value) => new Intl.NumberFormat("ru-RU").format(Number(value) || 0);
      const date = (value) => {
        const timestamp = Date.parse(String(value ?? ""));
        return Number.isFinite(timestamp) ? new Date(timestamp).toLocaleString("ru-RU", { dateStyle: "short", timeStyle: "short" }) : "\u2014";
      };
      const metric = (label, value) => '<div class="rim-zc-analytics-stat"><b>' + number(value) + "</b><small>" + label + "</small></div>";
      const top = Array.isArray(stats.top_members) ? stats.top_members : [];
      const actions = Array.isArray(stats.recent_actions) ? stats.recent_actions : [];
      const topHtml = top.length ? top.map(
        (row, index) => '<div class="rim-zc-analytics-row"><span><b>' + (index + 1) + ". " + escapeHtml(row.display_name || row.username || "\u0423\u0447\u0430\u0441\u0442\u043D\u0438\u043A") + "</b><small>" + escapeHtml(row.username ? "@" + row.username : "\u0423\u0447\u0430\u0441\u0442\u043D\u0438\u043A \u0433\u0440\u0443\u043F\u043F\u044B") + "</small></span><span><b>" + number(row.message_count) + "</b><small>\u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0439</small></span></div>"
      ).join("") : '<p class="rim-zc-note">\u041F\u043E\u043A\u0430 \u043D\u0435\u0442 \u043D\u0430\u043A\u043E\u043F\u043B\u0435\u043D\u043D\u043E\u0439 \u0441\u0442\u0430\u0442\u0438\u0441\u0442\u0438\u043A\u0438 \u0430\u043A\u0442\u0438\u0432\u043D\u043E\u0441\u0442\u0438.</p>';
      const actionHtml = actions.length ? actions.map(
        (row) => '<div class="rim-zc-analytics-row"><span><b>' + escapeHtml(String(row.action || "\u0414\u0435\u0439\u0441\u0442\u0432\u0438\u0435").replace(/[_-]+/g, " ")) + "</b><small>\u041C\u043E\u0434\u0435\u0440\u0430\u0446\u0438\u044F \u0433\u0440\u0443\u043F\u043F\u044B</small></span><small>" + escapeHtml(date(row.created_at)) + "</small></div>"
      ).join("") : '<p class="rim-zc-note">\u041D\u0435\u0434\u0430\u0432\u043D\u0438\u0445 \u0434\u0435\u0439\u0441\u0442\u0432\u0438\u0439 \u043C\u043E\u0434\u0435\u0440\u0430\u0446\u0438\u0438 \u043D\u0435\u0442.</p>';
      const current = this.root?.querySelector?.("[data-zc-analytics]");
      if (!current || generation !== this.generation || current !== target) return;
      current.innerHTML = '<div class="rim-zc-section-head"><h3>\u0410\u043D\u0430\u043B\u0438\u0442\u0438\u043A\u0430 \u0433\u0440\u0443\u043F\u043F\u044B</h3><small>\u041E\u0431\u043D\u043E\u0432\u043B\u0435\u043D\u043E: ' + escapeHtml(date(stats.generated_at)) + '</small></div><div class="rim-zc-analytics-grid">' + metric("\u0423\u0447\u0430\u0441\u0442\u043D\u0438\u043A\u0438", stats.member_count) + metric("\u0421\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u044F", stats.message_count) + metric("\u0410\u043A\u0442\u0438\u0432\u043D\u044B \u0437\u0430 7 \u0434\u043D\u0435\u0439", stats.active_members_7d) + metric("\u041F\u0440\u0435\u0434\u0443\u043F\u0440\u0435\u0436\u0434\u0435\u043D\u0438\u044F", stats.active_warnings) + metric("\u0410\u043A\u0442\u0438\u0432\u043D\u044B\u0435 \u043C\u0443\u0442\u044B", stats.active_mutes) + metric("\u0411\u043B\u043E\u043A\u0438\u0440\u043E\u0432\u043A\u0438", stats.active_bans) + '</div><div class="rim-zc-analytics-list"><div class="rim-zc-section-head"><h3>\u0410\u043A\u0442\u0438\u0432\u043D\u044B\u0435 \u0443\u0447\u0430\u0441\u0442\u043D\u0438\u043A\u0438</h3><small>\u0422\u043E\u043F-5 \u043F\u043E \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u044F\u043C</small></div>' + topHtml + '</div><div class="rim-zc-analytics-list"><div class="rim-zc-section-head"><h3>\u041F\u043E\u0441\u043B\u0435\u0434\u043D\u0438\u0435 \u0434\u0435\u0439\u0441\u0442\u0432\u0438\u044F</h3><small>' + number(stats.moderation_actions) + " \u0432\u0441\u0435\u0433\u043E</small></div>" + actionHtml + "</div>";
    } catch (error) {
      this.logger?.warn?.("zladen.console.analytics_failed", { message: errorMessage(error) });
      const current = this.root?.querySelector?.("[data-zc-analytics]");
      if (current && generation === this.generation && current === target && String(this.group?.id) === String(conversationId)) {
        current.innerHTML = '<div class="rim-zc-section-head"><h3>\u0410\u043D\u0430\u043B\u0438\u0442\u0438\u043A\u0430 \u0433\u0440\u0443\u043F\u043F\u044B</h3></div><p class="rim-zc-note">\u0410\u043D\u0430\u043B\u0438\u0442\u0438\u043A\u0430 \u0432\u0440\u0435\u043C\u0435\u043D\u043D\u043E \u043D\u0435\u0434\u043E\u0441\u0442\u0443\u043F\u043D\u0430. \u041E\u0441\u0442\u0430\u043B\u044C\u043D\u044B\u0435 \u043D\u0430\u0441\u0442\u0440\u043E\u0439\u043A\u0438 \u0417\u043B\u044B\u0434\u0438 \u043F\u0440\u043E\u0434\u043E\u043B\u0436\u0430\u044E\u0442 \u0440\u0430\u0431\u043E\u0442\u0430\u0442\u044C.</p>';
      }
    }
  }
  async #click(event) {
    const button = event.target?.closest("[data-zc]");
    if (!button || !this.root?.contains?.(button)) return;
    if (button.dataset.zc === "close") {
      this.window?.closeModal?.();
      this.dispose();
      return;
    }
    if (button.dataset.zc === "connect") {
      if (this.connecting) return;
      const conversationId = this.group?.id;
      const generation = this.generation;
      if (!conversationId) return;
      this.connecting = true;
      button.disabled = true;
      button.textContent = "\u041F\u043E\u0434\u043A\u043B\u044E\u0447\u0430\u0435\u043C \u0417\u043B\u044B\u0434\u044E\u2026";
      try {
        const result = await this.window?.rimGroupAddZladen?.(conversationId);
        if (generation !== this.generation) return;
        if (result?.ok) {
          await this.open(conversationId);
        } else if (this.root?.contains?.(button)) {
          button.disabled = false;
          button.textContent = "\u041F\u043E\u0432\u0442\u043E\u0440\u0438\u0442\u044C \u043F\u043E\u0434\u043A\u043B\u044E\u0447\u0435\u043D\u0438\u0435";
        }
      } catch (error) {
        this.logger?.warn?.("zladen.console.connect_failed", { message: errorMessage(error) });
        if (generation === this.generation && this.root?.contains?.(button)) {
          button.disabled = false;
          button.textContent = "\u041F\u043E\u0432\u0442\u043E\u0440\u0438\u0442\u044C \u043F\u043E\u0434\u043A\u043B\u044E\u0447\u0435\u043D\u0438\u0435";
          this.#say("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u043F\u043E\u0434\u043A\u043B\u044E\u0447\u0438\u0442\u044C \u0417\u043B\u044B\u0434\u044E. \u041F\u0440\u043E\u0432\u0435\u0440\u044C\u0442\u0435 \u0441\u0432\u044F\u0437\u044C \u0438 \u043F\u043E\u0432\u0442\u043E\u0440\u0438\u0442\u0435 \u043F\u043E\u043F\u044B\u0442\u043A\u0443.");
        }
      } finally {
        this.connecting = false;
      }
      return;
    }
    if (button.dataset.zc === "preset") {
      if (button.disabled) return;
      button.disabled = true;
      try {
        await this.sendCommand(button.dataset.command || "");
      } finally {
        if (this.root?.contains?.(button)) button.disabled = false;
      }
    }
  }
  async #submit(event) {
    const form = event.target?.closest("[data-zcf]");
    if (!form || !this.root?.contains?.(form)) return;
    event.preventDefault();
    if (form.dataset?.submitting === "true") return;
    form.dataset.submitting = "true";
    const submitButtons = Array.from(form.querySelectorAll('button[type="submit"]') || []);
    const previousDisabledStates = submitButtons.map((button) => button.disabled);
    for (const button of submitButtons) button.disabled = true;
    form.setAttribute?.("aria-busy", "true");
    try {
      const data = new FormData(form);
      let command = "";
      if (form.dataset.zcf === "trigger") {
        command = buildZladenTriggerCommand({
          name: String(data.get("name") ?? ""),
          matchType: String(data.get("matchType") ?? "contains"),
          matchValue: String(data.get("matchValue") ?? ""),
          actionType: String(data.get("actionType") ?? "reply"),
          actionValue: String(data.get("actionValue") ?? "")
        });
      } else if (form.dataset.zcf === "join") {
        command = buildZladenJoinTriggerCommand({ name: String(data.get("name") ?? ""), text: String(data.get("text") ?? "") });
      } else if (form.dataset.zcf === "filter-word") {
        const action = String(data.get("action") || "add");
        const term = field(data.get("term"), 64, "\u0424\u0440\u0430\u0437\u0430 \u0444\u0438\u043B\u044C\u0442\u0440\u0430").toLowerCase();
        if (term.length < 2) throw new Error("\u0424\u0440\u0430\u0437\u0430 \u0444\u0438\u043B\u044C\u0442\u0440\u0430 \u0434\u043E\u043B\u0436\u043D\u0430 \u0441\u043E\u0434\u0435\u0440\u0436\u0430\u0442\u044C \u043C\u0438\u043D\u0438\u043C\u0443\u043C \u0434\u0432\u0430 \u0441\u0438\u043C\u0432\u043E\u043B\u0430.");
        if (!["add", "del"].includes(action)) throw new Error("\u041D\u0435\u0438\u0437\u0432\u0435\u0441\u0442\u043D\u043E\u0435 \u0434\u0435\u0439\u0441\u0442\u0432\u0438\u0435 \u0444\u0438\u043B\u044C\u0442\u0440\u0430.");
        command = "\u0444\u0438\u043B\u044C\u0442\u0440 \u0441\u043B\u043E\u0432\u043E " + (action === "add" ? "\u0434\u043E\u0431\u0430\u0432\u0438\u0442\u044C" : "\u0443\u0434\u0430\u043B\u0438\u0442\u044C") + " " + term;
      } else if (form.dataset.zcf === "command") {
        command = String(data.get("command") ?? "").trim();
        if (!isZladenCommandText(command)) throw new Error("\u0412\u0432\u0435\u0434\u0438\u0442\u0435 \u0440\u0443\u0441\u0441\u043A\u0443\u044E \u043A\u043E\u043C\u0430\u043D\u0434\u0443 \u0438\u043B\u0438 \u043A\u043E\u043C\u0430\u043D\u0434\u0443 \u0441\u0442\u0430\u0440\u043E\u0433\u043E \u0444\u043E\u0440\u043C\u0430\u0442\u0430.");
      }
      if (command && await this.sendCommand(command)) form.reset();
    } catch (error) {
      this.#say(errorMessage(error) || "\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u043F\u043E\u0434\u0433\u043E\u0442\u043E\u0432\u0438\u0442\u044C \u043A\u043E\u043C\u0430\u043D\u0434\u0443.");
    } finally {
      delete form.dataset.submitting;
      form.removeAttribute?.("aria-busy");
      submitButtons.forEach((button, index) => {
        button.disabled = previousDisabledStates[index];
      });
    }
  }
  async sendCommand(command) {
    const user = this.getUser?.();
    const conversationId = this.group?.id;
    const generation = this.generation;
    const userId = user?.id;
    const text = String(command || "").trim();
    if (!conversationId || !userId || !isZladenCommandText(text)) return this.#say("\u041D\u0435\u043A\u043E\u0440\u0440\u0435\u043A\u0442\u043D\u0430\u044F \u043A\u043E\u043C\u0430\u043D\u0434\u0430.");
    try {
      const group = await this.client.from("conversations").select("id,type,e2e_mode,is_secret").eq("id", conversationId).maybeSingle();
      if (generation !== this.generation || String(this.group?.id) !== String(conversationId) || String(this.getUser?.()?.id || "") !== String(userId)) return false;
      if (group.error || !group.data || String(group.data.id) !== String(conversationId) || group.data.type !== "group" || ["required", "pending"].includes(group.data.e2e_mode) || group.data.is_secret === true) {
        return this.#say("\u041A\u043E\u043C\u0430\u043D\u0434\u0430 \u043D\u0435 \u043E\u0442\u043F\u0440\u0430\u0432\u043B\u0435\u043D\u0430: \u0433\u0440\u0443\u043F\u043F\u0430 \u043D\u0435\u0434\u043E\u0441\u0442\u0443\u043F\u043D\u0430 \u0438\u043B\u0438 \u0437\u0430\u0449\u0438\u0449\u0435\u043D\u0430 E2E.");
      }
      const randomId = globalThis.crypto?.randomUUID?.() || Date.now() + "-" + Math.random().toString(36).slice(2);
      const result = await this.client.from("chat_messages").insert({
        conversation_id: conversationId,
        sender_id: userId,
        body: text,
        client_message_id: "zladen-ui:" + randomId
      }).select("id").maybeSingle();
      if (result.error) {
        this.logger?.warn?.("zladen.console.command_failed", { command: text.split(/\s+/)[0], message: result.error.message });
        this.#say(result.error.message || "\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u043E\u0442\u043F\u0440\u0430\u0432\u0438\u0442\u044C \u043A\u043E\u043C\u0430\u043D\u0434\u0443.");
        return false;
      }
      if (generation !== this.generation || String(this.group?.id) !== String(conversationId)) return true;
      this.window?.closeModal?.();
      try {
        await this.window?.openConversation?.(conversationId);
        await this.window?.loadMessages?.();
      } catch (error) {
        this.logger?.warn?.("zladen.console.open_chat_after_command.failed", { message: errorMessage(error) });
      }
      this.#say("\u041A\u043E\u043C\u0430\u043D\u0434\u0430 \u043E\u0442\u043F\u0440\u0430\u0432\u043B\u0435\u043D\u0430. \u041E\u0442\u0432\u0435\u0442 \u0417\u043B\u044B\u0434\u0438 \u043F\u043E\u044F\u0432\u0438\u0442\u0441\u044F \u0432 \u043F\u0435\u0440\u0435\u043F\u0438\u0441\u043A\u0435 \u0433\u0440\u0443\u043F\u043F\u044B.");
      return true;
    } catch (error) {
      this.logger?.warn?.("zladen.console.command_failed", {
        command: text.split(/\s+/)[0],
        message: errorMessage(error)
      });
      if (generation === this.generation && String(this.group?.id) === String(conversationId)) {
        this.#say("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u043E\u0442\u043F\u0440\u0430\u0432\u0438\u0442\u044C \u043A\u043E\u043C\u0430\u043D\u0434\u0443. \u041F\u0440\u043E\u0432\u0435\u0440\u044C\u0442\u0435 \u0441\u043E\u0435\u0434\u0438\u043D\u0435\u043D\u0438\u0435 \u0438 \u043F\u043E\u0432\u0442\u043E\u0440\u0438\u0442\u0435 \u043F\u043E\u043F\u044B\u0442\u043A\u0443.");
      }
      return false;
    }
  }
  #say(message) {
    this.notify(String(message || "\u041D\u0435\u0438\u0437\u0432\u0435\u0441\u0442\u043D\u0430\u044F \u043E\u0448\u0438\u0431\u043A\u0430"));
    return false;
  }
  dispose() {
    this.generation += 1;
    this.root?.removeEventListener?.("click", this.onClick);
    this.root?.removeEventListener?.("submit", this.onSubmit);
    this.root = null;
    this.group = null;
    this.connecting = false;
  }
}
export {
  ZladenGroupConsoleController,
  buildZladenJoinTriggerCommand,
  buildZladenTriggerCommand,
  isZladenCommandText
};
