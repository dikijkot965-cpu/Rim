const CONNECTION = Object.freeze({
  ONLINE: "online",
  OFFLINE: "offline",
  RECONNECTING: "reconnecting",
  UNKNOWN: "unknown"
});
function resolveConnectionStatus(snap = {}) {
  if (snap.online === false) {
    return { status: CONNECTION.OFFLINE, label: "\u041D\u0435\u0442 \u0441\u0435\u0442\u0438", severity: "bad" };
  }
  if (snap.reconnecting) {
    return { status: CONNECTION.RECONNECTING, label: "\u0412\u043E\u0441\u0441\u0442\u0430\u043D\u043E\u0432\u043B\u0435\u043D\u0438\u0435 \u0441\u0432\u044F\u0437\u0438\u2026", severity: "warn" };
  }
  if (snap.online === true) {
    return { status: CONNECTION.ONLINE, label: "\u041D\u0430 \u0441\u0432\u044F\u0437\u0438", severity: "ok" };
  }
  return { status: CONNECTION.UNKNOWN, label: "\u0421\u0442\u0430\u0442\u0443\u0441 \u0441\u0432\u044F\u0437\u0438 \u043D\u0435\u0438\u0437\u0432\u0435\u0441\u0442\u0435\u043D", severity: "warn" };
}
export {
  CONNECTION,
  resolveConnectionStatus
};
