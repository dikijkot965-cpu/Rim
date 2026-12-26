const PUBLIC_TABS = Object.freeze([
  Object.freeze({ key: "posts", label: "\u041F\u0443\u0431\u043B\u0438\u043A\u0430\u0446\u0438\u0438" }),
  Object.freeze({ key: "media", label: "\u041C\u0435\u0434\u0438\u0430" }),
  Object.freeze({ key: "links", label: "\u0421\u0441\u044B\u043B\u043A\u0438" }),
  Object.freeze({ key: "about", label: "\u041E \u043A\u0430\u043D\u0430\u043B\u0435" })
]);
const MANAGER_TABS = Object.freeze([
  Object.freeze({ key: "stats", label: "\u0421\u0442\u0430\u0442\u0438\u0441\u0442\u0438\u043A\u0430" }),
  Object.freeze({ key: "management", label: "\u0423\u043F\u0440\u0430\u0432\u043B\u0435\u043D\u0438\u0435" }),
  Object.freeze({ key: "members", label: "\u041F\u043E\u0434\u043F\u0438\u0441\u0447\u0438\u043A\u0438" }),
  Object.freeze({ key: "admins", label: "\u0410\u0434\u043C\u0438\u043D\u0438\u0441\u0442\u0440\u0430\u0442\u043E\u0440\u044B" }),
  Object.freeze({ key: "requests", label: "\u0417\u0430\u044F\u0432\u043A\u0438" }),
  Object.freeze({ key: "scheduled", label: "\u041E\u0442\u043B\u043E\u0436\u0435\u043D\u043D\u044B\u0435" }),
  Object.freeze({ key: "audit", label: "\u0416\u0443\u0440\u043D\u0430\u043B \u0434\u0435\u0439\u0441\u0442\u0432\u0438\u0439" })
]);
function getChannelTabs({ manager = false } = {}) {
  return manager ? [...PUBLIC_TABS, ...MANAGER_TABS] : [...PUBLIC_TABS];
}
function isChannelTabAvailable(value, options = {}) {
  return typeof value === "string" && getChannelTabs(options).some((tab) => tab.key === value);
}
function normalizeChannelTab(value, options = {}) {
  return getChannelTabs(options).find((tab) => tab.key === value)?.key ?? "posts";
}
function getChannelTabFocusIndex(currentIndex, key, tabCount) {
  if (typeof tabCount !== "number" || !Number.isInteger(tabCount) || tabCount < 1 || typeof currentIndex !== "number" || !Number.isInteger(currentIndex)) return null;
  if (currentIndex < 0 || currentIndex >= tabCount) return null;
  if (key === "Home") return 0;
  if (key === "End") return tabCount - 1;
  if (key === "ArrowRight") return (currentIndex + 1) % tabCount;
  if (key === "ArrowLeft") return (currentIndex - 1 + tabCount) % tabCount;
  return null;
}
function renderChannelTabs({
  activeTab = "posts",
  manager = false
} = {}) {
  const tabs = getChannelTabs({ manager });
  const active = normalizeChannelTab(activeTab, { manager });
  const buttons = tabs.map(({ key, label }) => {
    const selected = active === key;
    return '<button type="button" role="tab" class="rim-cf-tab' + (selected ? " active" : "") + '" data-rim-cf-action="tab" data-tab="' + key + '" aria-selected="' + String(selected) + '" aria-controls="rimChannelTabPanel" tabindex="' + (selected ? "0" : "-1") + '" aria-current="' + (selected ? "page" : "false") + '">' + label + "</button>";
  }).join("");
  return '<nav class="rim-cf-tabs" role="tablist" aria-label="\u0420\u0430\u0437\u0434\u0435\u043B\u044B \u043A\u0430\u043D\u0430\u043B\u0430">' + buttons + "</nav>";
}
export {
  getChannelTabFocusIndex,
  getChannelTabs,
  isChannelTabAvailable,
  normalizeChannelTab,
  renderChannelTabs
};
