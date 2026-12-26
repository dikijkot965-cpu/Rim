/**
 * Channel tab policy and accessible tab navigation.
 *
 * This module contains presentation policy only. It never grants data access:
 * all channel data and mutations remain protected by Supabase RLS/RPC contracts.
 */
export type ChannelTabKey = 'posts' | 'media' | 'links' | 'about' | 'stats' | 'management' | 'members' | 'admins' | 'requests' | 'scheduled' | 'audit';
export interface ChannelTab {
  readonly key: ChannelTabKey;
  readonly label: string;
}
export interface ChannelTabOptions {
  readonly manager?: boolean;
}

const PUBLIC_TABS: readonly ChannelTab[] = Object.freeze([
  Object.freeze({ key: 'posts', label: 'Публикации' }),
  Object.freeze({ key: 'media', label: 'Медиа' }),
  Object.freeze({ key: 'links', label: 'Ссылки' }),
  Object.freeze({ key: 'about', label: 'О канале' })
]);

const MANAGER_TABS: readonly ChannelTab[] = Object.freeze([
  Object.freeze({ key: 'stats', label: 'Статистика' }),
  Object.freeze({ key: 'management', label: 'Управление' }),
  Object.freeze({ key: 'members', label: 'Подписчики' }),
  Object.freeze({ key: 'admins', label: 'Администраторы' }),
  Object.freeze({ key: 'requests', label: 'Заявки' }),
  Object.freeze({ key: 'scheduled', label: 'Отложенные' }),
  Object.freeze({ key: 'audit', label: 'Журнал действий' })
]);

export function getChannelTabs({ manager = false }: ChannelTabOptions = {}): ChannelTab[] {
  return manager ? [...PUBLIC_TABS, ...MANAGER_TABS] : [...PUBLIC_TABS];
}

export function isChannelTabAvailable(value: unknown, options: ChannelTabOptions = {}): boolean {
  return typeof value === 'string' && getChannelTabs(options).some(tab => tab.key === value);
}

export function normalizeChannelTab(value: unknown, options: ChannelTabOptions = {}): ChannelTabKey {
  return getChannelTabs(options).find(tab => tab.key === value)?.key ?? 'posts';
}

/**
 * Returns the next tab index for standard horizontal tab-list keys.
 * null means that the key is not a navigation key or there are no tabs.
 */
export function getChannelTabFocusIndex(currentIndex: number, key: string, tabCount: number): number | null {
  if (typeof tabCount !== 'number' || !Number.isInteger(tabCount) || tabCount < 1 ||
      typeof currentIndex !== 'number' || !Number.isInteger(currentIndex)) return null;
  if (currentIndex < 0 || currentIndex >= tabCount) return null;
  if (key === 'Home') return 0;
  if (key === 'End') return tabCount - 1;
  if (key === 'ArrowRight') return (currentIndex + 1) % tabCount;
  if (key === 'ArrowLeft') return (currentIndex - 1 + tabCount) % tabCount;
  return null;
}

export function renderChannelTabs({
  activeTab = 'posts',
  manager = false
}: { readonly activeTab?: unknown; readonly manager?: boolean } = {}): string {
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
