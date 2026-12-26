function isPoint(value) {
  return typeof value === "object" && value !== null && "x" in value && "y" in value;
}
function isCommentSwipeReplyGesture(start, end, threshold = 56) {
  if (!isPoint(start) || !isPoint(end) || typeof threshold !== "number" || !Number.isFinite(threshold) || threshold <= 0) return false;
  const coordinates = [start.x, start.y, end.x, end.y];
  if (coordinates.some((value) => typeof value !== "number" || !Number.isFinite(value))) return false;
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  return dx <= -threshold && Math.abs(dx) > Math.abs(dy) * 1.25;
}
function sanitizeChannelMediaUrl(value) {
  const raw = String(value ?? "").trim();
  if (!raw || /[\u0000-\u001f\u007f]/.test(raw) || raw.includes("\\")) return "";
  if (/^https?:\/\//i.test(raw)) {
    try {
      const parsed = new URL(raw);
      if (!["http:", "https:"].includes(parsed.protocol) || !parsed.hostname) return "";
      // Signed Storage URLs are HTTPS in production. Permit plain HTTP only
      // for loopback development endpoints, never arbitrary remote hosts.
      const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(parsed.hostname.toLowerCase());
      if (parsed.protocol === "http:" && !loopback) return "";
      if (parsed.username || parsed.password) return "";
      return raw;
    } catch {
      return "";
    }
  }
  if (raw.startsWith("/") && !raw.startsWith("//") && !raw.includes("\\")) return raw;
  return "";
}
export {
  isCommentSwipeReplyGesture,
  sanitizeChannelMediaUrl
};
