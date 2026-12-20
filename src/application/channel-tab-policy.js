/**
 * Channel tab policy and accessible tab navigation.
 *
 * This module contains presentation policy only. It never grants data access:
 * all channel data and mutations remain protected by Supabase RLS/RPC contracts.
 */
const PUBLIC_TABS = Object.freeze([
  Object.freeze({ key: 'posts', label: 'Публикации' }),
  Object.freeze({ key: 'media', label: 'Медиа' }),
  Object.freeze({ key: 'links', label: 'Ссылки' }),
  Object.freeze({ key: 'about', label: 'О канале' })
]);

const MANAGER_TABS = Object.freeze([
  Object.freeze({ key: 'members', label: 'Подписчики' }),
  Object.freeze({ key: 'admins', label: 'Администраторы' }),
  Object.freeze({ key: 'requests', label: 'Заявки' }),
  Object.freeze({ key: 'scheduled', label: 'Отложенные' }),
  Object.freeze({ key: 'audit', label: 'Журнал действий' })
]);

export function getChannelTabs({ manager = false } = {}) {
  return manager ? [...PUBLIC_TABS, ...MANAGER_TABS] : [...PUBLIC_TABS];
}

export function isChannelTabAvailable(value, options = {}) {
  const key = typeof value === 'string' ? value : '';
  return getChannelTabs(options).some(tab => tab.key === key);
}

export function normalizeChannelTab(value, options = {}) {
  return isChannelTabAvailable(value, options) ? value : 'posts';
}

/**
 * Returns the next tab index for standard horizontal tab-list keys.
 * null means that the key is not a navigation key or there are no tabs.
 */
export function getChannelTabFocusIndex(currentIndex, key, tabCount) {
  if (!Number.isInteger(tabCount) || tabCount < 1 || !Number.isInteger(currentIndex)) return null;
  if (currentIndex < 0 || currentIndex >= tabCount) return null;
  if (key === 'Home') return 0;
  if (key === 'End') return tabCount - 1;
  if (key === 'ArrowRight') return (currentIndex + 1) % tabCount;
  if (key === 'ArrowLeft') return (currentIndex - 1 + tabCount) % tabCount;
  return null;
}

export function renderChannelTabs({ activeTab = 'posts', manager = false } = {}) {
  const tabs = getChannelTabs({ manager });
  const active = normalizeChannelTab(activeTab, { manager });
  const buttons = tabs.map(({ key, label }) => {
    const selected = active === key;
    return '<button type="button" role="tab" class="rim-cf-tab' + (selected ? ' active' : '') +
      '" data-rim-cf-action="tab" data-tab="' + key + '" aria-selected="' + String(selected) +
      '" aria-controls="rimChannelTabPanel" tabindex="' + (selected ? '0' : '-1') +
      '" aria-current="' + (selected ? 'page' : 'false') + '">' + label + '</button>';
  }).join('');
  return '<nav class="rim-cf-tabs" role="tablist" aria-label="Разделы канала">' + buttons + '</nav>';
}
