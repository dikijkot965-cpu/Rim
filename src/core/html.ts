/**
 * Canonical HTML escaping for RIM UI surfaces.
 *
 * Keep HTML text/attribute escaping separate from JavaScript string escaping:
 * callers must use the helper that matches the destination context.
 */
const HTML_ESCAPE_MAP: Readonly<Record<string, string>> = Object.freeze({
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;'
});

export function escapeHtml(value: unknown): string {
  return String(value ?? '').replace(/[&<>"']/g, character => HTML_ESCAPE_MAP[character]);
}

export function escapeAttr(value: unknown): string {
  return escapeHtml(value);
}

/**
 * Escapes a value for insertion into a quoted JavaScript string literal.
 * This is not a substitute for JSON serialization or a DOM text API.
 */
export function escapeJsString(value: unknown): string {
  return String(value ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/'/g, "\\'")
    .replace(/"/g, '\\"')
    .replace(/\n/g, '\\n')
    .replace(/\r/g, '\\r')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029')
    .replace(/</g, '\\u003c');
}
