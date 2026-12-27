function required(value, key) {
  if (!value || typeof value !== "string") throw new Error(`Missing configuration: ${key}`);
  return value;
}
function finiteNumber(value, fallback) {
  const parsed = Number(value || fallback);
  return Number.isFinite(parsed) ? parsed : fallback;
}
function positiveNumber(value, fallback) {
  const parsed = finiteNumber(value, fallback);
  return parsed > 0 ? parsed : fallback;
}
function readConfig(source = typeof document === "undefined" ? {} : document.documentElement.dataset) {
  const runtimeWindow = typeof window === "undefined" ? void 0 : window;
  const requestTimeoutMs = positiveNumber(source.requestTimeoutMs, 12e3);
  const pageSize = Math.min(100, Math.max(20, finiteNumber(source.pageSize, 50)));
  return Object.freeze({
    supabaseUrl: required(source.supabaseUrl || runtimeWindow?.RIM_CONFIG?.supabaseUrl || runtimeWindow?.SUPABASE_URL, "supabaseUrl"),
    supabaseAnonKey: required(source.supabaseAnonKey || runtimeWindow?.RIM_CONFIG?.supabaseAnonKey || runtimeWindow?.SUPABASE_ANON_KEY, "supabaseAnonKey"),
    appVersion: source.appVersion || "2.0.0",
    requestTimeoutMs,
    pageSize
  });
}
export {
  readConfig
};
