const MARKER_PATTERN = /^RIM_E2E_LAB_TEST:([0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}):(direct|group|private_channel)$/i;
/** Parse only canonical UUID-scoped RIM E2E lab markers. */
export function parseE2ELabMarker(value) { const match = MARKER_PATTERN.exec(String(value || '').trim()); return match ? { runId: match[1], scopeType: match[2] } : null; }
