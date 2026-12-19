/**
 * Pure date/time presentation helpers for channel posts and activity.
 * Kept outside the DOM controller to make invalid-date behavior testable.
 */
export function formatWhen(value) {
  if (!value) return '—';
  try {
    const date = new Date(value);
    return Number.isFinite(date.getTime()) ? date.toLocaleString('ru-RU') : '—';
  } catch {
    return '—';
  }
}

export function formatPostDay(value, now = new Date()) {
  let date;
  let today;
  try {
    date = new Date(value);
    today = now instanceof Date ? new Date(now.getTime()) : new Date(now);
  } catch {
    return 'Без даты';
  }
  if (!Number.isFinite(date.getTime()) || !Number.isFinite(today.getTime())) return 'Без даты';

  const start = current => new Date(current.getFullYear(), current.getMonth(), current.getDate()).getTime();
  const delta = Math.round((start(today) - start(date)) / 86400000);
  if (delta === 0) return 'Сегодня';
  if (delta === 1) return 'Вчера';
  return date.toLocaleDateString('ru-RU', {
    day: 'numeric',
    month: 'long',
    year: date.getFullYear() === today.getFullYear() ? undefined : 'numeric'
  });
}

export function formatPostTime(value) {
  try {
    const date = new Date(value);
    return Number.isFinite(date.getTime())
      ? date.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })
      : '—';
  } catch {
    return '—';
  }
}
