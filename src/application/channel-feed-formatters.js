function formatWhen(value) {
  if (!value) return "\u2014";
  try {
    const date = new Date(value);
    return Number.isFinite(date.getTime()) ? date.toLocaleString("ru-RU") : "\u2014";
  } catch {
    return "\u2014";
  }
}
function formatPostDay(value, now = /* @__PURE__ */ new Date()) {
  let date;
  let today;
  try {
    date = new Date(value);
    today = now instanceof Date ? new Date(now.getTime()) : new Date(now);
  } catch {
    return "\u0411\u0435\u0437 \u0434\u0430\u0442\u044B";
  }
  if (!Number.isFinite(date.getTime()) || !Number.isFinite(today.getTime())) return "\u0411\u0435\u0437 \u0434\u0430\u0442\u044B";
  const start = (current) => new Date(current.getFullYear(), current.getMonth(), current.getDate()).getTime();
  const delta = Math.round((start(today) - start(date)) / 864e5);
  if (delta === 0) return "\u0421\u0435\u0433\u043E\u0434\u043D\u044F";
  if (delta === 1) return "\u0412\u0447\u0435\u0440\u0430";
  return date.toLocaleDateString("ru-RU", {
    day: "numeric",
    month: "long",
    year: date.getFullYear() === today.getFullYear() ? void 0 : "numeric"
  });
}
function formatPostTime(value) {
  try {
    const date = new Date(value);
    return Number.isFinite(date.getTime()) ? date.toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" }) : "\u2014";
  } catch {
    return "\u2014";
  }
}
export {
  formatPostDay,
  formatPostTime,
  formatWhen
};
