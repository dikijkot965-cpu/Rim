/**
 * Pure rendering helpers shared by the Channel Feed controller.
 * Keeping escaping and small view-model transforms independent makes their
 * security and data-shape contracts directly testable.
 */
export type ReactionCategory = 'faces' | 'hearts' | 'animals' | 'nature' | 'food' | 'activity' | 'travel' | 'symbols';

export function escapeHtml(value: unknown): string {
  return String(value ?? '').replace(/[&<>"']/g, character => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  })[character] || character);
}

export function getReactionCategory(emoji: unknown): ReactionCategory {
  if (typeof emoji !== 'string' || emoji.length === 0) return 'symbols';
  const cp = emoji.codePointAt(0) ?? 0;
  if (cp >= 0x1F600 && cp <= 0x1F64F || cp >= 0x1F910 && cp <= 0x1F92F || cp >= 0x1F970 && cp <= 0x1F976 || cp >= 0x1F978 && cp <= 0x1F97A) return 'faces';
  if (['❤️','🩷','🧡','💛','💚','💙','🩵','💜','🤎','🖤','🩶','🤍','💔','❤️‍🔥','❤️‍🩹','💕','💖','💗','💓','💞','💘','💝','💟','❣️'].includes(emoji)) return 'hearts';
  if (cp >= 0x1F400 && cp <= 0x1F43F || cp >= 0x1F980 && cp <= 0x1F9AE) return 'animals';
  if (cp >= 0x1F300 && cp <= 0x1F32C || cp >= 0x1F330 && cp <= 0x1F335 || ['🌹','🌷','🌸','🌼','🌻','🌺','🍀','🌿','🎄','🌲'].includes(emoji)) return 'nature';
  if (cp >= 0x1F32D && cp <= 0x1F37F || cp >= 0x1F950 && cp <= 0x1F96F) return 'food';
  if (cp >= 0x1F3A0 && cp <= 0x1F3FF || ['⚽','⚾','🏀','🏈','🎾','🏐','🏉','🥏','🎱','🏓','🏸','🏒','🏑','🥍','🏏','🥅','⛳','🏹','🎣','🤿','🥊','🥋','🎽','🛹','🛼','⛸️','🥌','🎿','⛷️','🏂','🏋️','🤼','🤸','⛹️','🤺','🤾','🏌️','🏇','🧘','🏆','🥇','🥈','🥉','🏅','🎖️'].includes(emoji)) return 'activity';
  if (cp >= 0x1F680 && cp <= 0x1F6FF) return 'travel';
  return 'symbols';
}

export function sum(rows: unknown, key: PropertyKey): number {
  const values: readonly unknown[] = Array.isArray(rows) ? rows : [];
  return values.reduce<number>((total, row) => {
    const value = typeof row === 'object' && row !== null
      ? (row as Record<PropertyKey, unknown>)[key]
      : undefined;
    return total + Number(value || 0);
  }, 0);
}
