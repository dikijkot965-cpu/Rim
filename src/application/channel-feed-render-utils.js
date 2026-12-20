/**
 * Pure rendering helpers shared by the Channel Feed controller.
 * Keeping escaping and small view-model transforms independent makes their
 * security and data-shape contracts directly testable.
 */
export function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, character => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  })[character]);
}

export function getReactionCategory(emoji) {
  const cp = emoji.codePointAt(0);
  if (cp >= 0x1F600 && cp <= 0x1F64F || cp >= 0x1F910 && cp <= 0x1F92F || cp >= 0x1F970 && cp <= 0x1F976 || cp >= 0x1F978 && cp <= 0x1F97A) return 'faces';
  if (['❤️','🩷','🧡','💛','💚','💙','🩵','💜','🤎','🖤','🩶','🤍','💔','❤️‍🔥','❤️‍🩹','💕','💖','💗','💓','💞','💘','💝','💟','❣️'].includes(emoji)) return 'hearts';
  if (cp >= 0x1F400 && cp <= 0x1F43F || cp >= 0x1F980 && cp <= 0x1F9AE) return 'animals';
  if (cp >= 0x1F300 && cp <= 0x1F32C || cp >= 0x1F330 && cp <= 0x1F335 || ['🌹','🌷','🌸','🌼','🌻','🌺','🍀','🌿','🎄','🌲'].includes(emoji)) return 'nature';
  if (cp >= 0x1F32D && cp <= 0x1F37F || cp >= 0x1F950 && cp <= 0x1F96F) return 'food';
  if (cp >= 0x1F3A0 && cp <= 0x1F3FF || ['⚽','⚾','🏀','🏈','🎾','🏐','🏉','🥏','🎱','🏓','🏸','🏒','🏑','🥍','🏏','🥅','⛳','🏹','🎣','🤿','🥊','🥋','🎽','🛹','🛼','⛸️','🥌','🎿','⛷️','🏂','🏋️','🤼','🤸','⛹️','🤺','🤾','🏌️','🏇','🧘','🏆','🥇','🥈','🥉','🏅','🎖️'].includes(emoji)) return 'activity';
  if (cp >= 0x1F680 && cp <= 0x1F6FF) return 'travel';
  return 'symbols';
}

export function sum(rows, key) {
  return (rows || []).reduce((total, row) => total + Number(row?.[key] || 0), 0);
}
