const EXACT_PUSH_HOSTS = new Set([
  "fcm.googleapis.com",
  "push.services.mozilla.com",
  "web.push.apple.com"
]);

const PUSH_HOST_SUFFIXES = [
  ".push.services.mozilla.com",
  ".notify.windows.com"
];

/**
 * Accept only known browser push-service origins.
 * Subscription endpoints are later contacted by the server, so arbitrary HTTPS
 * URLs would turn this endpoint into an authenticated SSRF primitive.
 */
export function isAllowedPushEndpoint(value) {
  if (typeof value !== "string" || value.length === 0 || value.length > 2048) return false;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username || url.password || url.port || url.hash) return false;
    const hostname = url.hostname.toLowerCase().replace(/\.$/, "");
    return EXACT_PUSH_HOSTS.has(hostname) ||
      PUSH_HOST_SUFFIXES.some(suffix => hostname.endsWith(suffix) && hostname.length > suffix.length);
  } catch {
    return false;
  }
}
