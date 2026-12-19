/**
 * Pure input-boundary policies for the channel feed.
 * Kept outside the DOM controller so URL and gesture rules can be tested
 * independently and reused without loading the feed presentation layer.
 */
export function isCommentSwipeReplyGesture(start, end, threshold = 56) {
  if (!start || !end) return false;
  const dx = Number(end.x) - Number(start.x);
  const dy = Number(end.y) - Number(start.y);
  return Number.isFinite(dx) && Number.isFinite(dy) && dx <= -Math.abs(threshold) && Math.abs(dx) > Math.abs(dy) * 1.25;
}

/**
 * Media URLs are untrusted database content. HTML escaping protects attributes,
 * but does not prevent dangerous URL schemes such as javascript: or data:.
 * Only absolute HTTP(S) URLs and same-origin root-relative paths are accepted.
 */
export function sanitizeChannelMediaUrl(value) {
  const raw = String(value ?? '').trim();
  if (!raw || /[\u0000-\u001f\u007f]/.test(raw) || raw.includes('\\')) return '';

  if (/^https?:\/\//i.test(raw)) {
    try {
      const parsed = new URL(raw);
      if (!['http:', 'https:'].includes(parsed.protocol) || !parsed.hostname) return '';
      if (parsed.username || parsed.password) return '';
      return raw;
    } catch {
      return '';
    }
  }

  if (raw.startsWith('/') && !raw.startsWith('//') && !raw.includes('\\')) return raw;
  return '';
}
