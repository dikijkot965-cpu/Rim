/**
 * Pure input-boundary policies for the channel feed.
 * Kept outside the DOM controller so URL and gesture rules can be tested
 * independently and reused without loading the feed presentation layer.
 */
interface Point {
  readonly x: unknown;
  readonly y: unknown;
}

function isPoint(value: unknown): value is Point {
  return typeof value === 'object' && value !== null && 'x' in value && 'y' in value;
}

export function isCommentSwipeReplyGesture(start: unknown, end: unknown, threshold: unknown = 56): boolean {
  if (!isPoint(start) || !isPoint(end) || typeof threshold !== 'number' || !Number.isFinite(threshold) || threshold <= 0) return false;

  // PointerEvent coordinates are numbers. Do not coerce null, strings or
  // arbitrary objects into coordinates: malformed input must never trigger
  // a reply action accidentally.
  const coordinates = [start.x, start.y, end.x, end.y];
  if (coordinates.some(value => typeof value !== 'number' || !Number.isFinite(value))) return false;

  const dx = (end.x as number) - (start.x as number);
  const dy = (end.y as number) - (start.y as number);
  return dx <= -threshold && Math.abs(dx) > Math.abs(dy) * 1.25;
}

/**
 * Media URLs are untrusted database content. HTML escaping protects attributes,
 * but does not prevent dangerous URL schemes such as javascript: or data:.
 * Only absolute HTTP(S) URLs and same-origin root-relative paths are accepted.
 */
export function sanitizeChannelMediaUrl(value: unknown): string {
  const raw = String(value ?? '').trim();
  if (!raw || /[\u0000-\u001f\u007f]/.test(raw) || raw.includes('\\')) return '';

  if (/^https?:\/\//i.test(raw)) {
    try {
      const parsed = new URL(raw);
      if (!['http:', 'https:'].includes(parsed.protocol) || !parsed.hostname) return '';
      // Signed Storage URLs are HTTPS in production. Permit plain HTTP only
      // for loopback development endpoints, never arbitrary remote hosts.
      const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(parsed.hostname.toLowerCase());
      if (parsed.protocol === 'http:' && !loopback) return '';
      if (parsed.username || parsed.password) return '';
      return raw;
    } catch {
      return '';
    }
  }

  if (raw.startsWith('/') && !raw.startsWith('//') && !raw.includes('\\')) return raw;
  return '';
}
