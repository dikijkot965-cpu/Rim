function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[character] || character);
}
function getReactionCategory(emoji) {
  if (typeof emoji !== "string" || emoji.length === 0) return "symbols";
  const cp = emoji.codePointAt(0) ?? 0;
  if (cp >= 128512 && cp <= 128591 || cp >= 129296 && cp <= 129327 || cp >= 129392 && cp <= 129398 || cp >= 129400 && cp <= 129402) return "faces";
  if (["\u2764\uFE0F", "\u{1FA77}", "\u{1F9E1}", "\u{1F49B}", "\u{1F49A}", "\u{1F499}", "\u{1FA75}", "\u{1F49C}", "\u{1F90E}", "\u{1F5A4}", "\u{1FA76}", "\u{1F90D}", "\u{1F494}", "\u2764\uFE0F\u200D\u{1F525}", "\u2764\uFE0F\u200D\u{1FA79}", "\u{1F495}", "\u{1F496}", "\u{1F497}", "\u{1F493}", "\u{1F49E}", "\u{1F498}", "\u{1F49D}", "\u{1F49F}", "\u2763\uFE0F"].includes(emoji)) return "hearts";
  if (cp >= 128e3 && cp <= 128063 || cp >= 129408 && cp <= 129454) return "animals";
  if (cp >= 127744 && cp <= 127788 || cp >= 127792 && cp <= 127797 || ["\u{1F339}", "\u{1F337}", "\u{1F338}", "\u{1F33C}", "\u{1F33B}", "\u{1F33A}", "\u{1F340}", "\u{1F33F}", "\u{1F384}", "\u{1F332}"].includes(emoji)) return "nature";
  if (cp >= 127789 && cp <= 127871 || cp >= 129360 && cp <= 129391) return "food";
  if (cp >= 127904 && cp <= 127999 || ["\u26BD", "\u26BE", "\u{1F3C0}", "\u{1F3C8}", "\u{1F3BE}", "\u{1F3D0}", "\u{1F3C9}", "\u{1F94F}", "\u{1F3B1}", "\u{1F3D3}", "\u{1F3F8}", "\u{1F3D2}", "\u{1F3D1}", "\u{1F94D}", "\u{1F3CF}", "\u{1F945}", "\u26F3", "\u{1F3F9}", "\u{1F3A3}", "\u{1F93F}", "\u{1F94A}", "\u{1F94B}", "\u{1F3BD}", "\u{1F6F9}", "\u{1F6FC}", "\u26F8\uFE0F", "\u{1F94C}", "\u{1F3BF}", "\u26F7\uFE0F", "\u{1F3C2}", "\u{1F3CB}\uFE0F", "\u{1F93C}", "\u{1F938}", "\u26F9\uFE0F", "\u{1F93A}", "\u{1F93E}", "\u{1F3CC}\uFE0F", "\u{1F3C7}", "\u{1F9D8}", "\u{1F3C6}", "\u{1F947}", "\u{1F948}", "\u{1F949}", "\u{1F3C5}", "\u{1F396}\uFE0F"].includes(emoji)) return "activity";
  if (cp >= 128640 && cp <= 128767) return "travel";
  return "symbols";
}
function sum(rows, key) {
  const values = Array.isArray(rows) ? rows : [];
  return values.reduce((total, row) => {
    const value = typeof row === "object" && row !== null ? row[key] : void 0;
    return total + Number(value || 0);
  }, 0);
}
export {
  escapeHtml,
  getReactionCategory,
  sum
};
