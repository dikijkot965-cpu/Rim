import {
  formatWhen,
  formatPostDay,
  formatPostTime
} from '../../src/application/channel-feed-formatters.ts';
import {
  isCommentSwipeReplyGesture,
  sanitizeChannelMediaUrl
} from '../../src/application/channel-feed-input-policy.ts';
import {
  getChannelTabs,
  normalizeChannelTab,
  getChannelTabFocusIndex,
  renderChannelTabs
} from '../../src/application/channel-tab-policy.ts';
import {
  createChannelPlaintextGate,
  type ChannelPlaintextScopeRepository
} from '../../src/application/channel-plaintext-policy.ts';

const formatted: string[] = [
  formatWhen('2026-12-26T00:00:00Z'),
  formatPostDay(new Date(), new Date()),
  formatPostTime(0)
];
const gesture: boolean = isCommentSwipeReplyGesture({ x: 100, y: 0 }, { x: 20, y: 2 });
const mediaUrl: string = sanitizeChannelMediaUrl('https://cdn.example.test/image.webp');
const tabs = getChannelTabs({ manager: true });
const selected = normalizeChannelTab('admins', { manager: true });
const focusIndex: number | null = getChannelTabFocusIndex(0, 'ArrowRight', tabs.length);
const html: string = renderChannelTabs({ activeTab: selected, manager: true });
const repository: ChannelPlaintextScopeRepository = {
  getScope: async () => ({ ok: true, value: { enabled: false } })
};
const gate = createChannelPlaintextGate({
  getUser: () => ({ id: 'user-1' }),
  getChannel: () => ({ id: 'channel-1', is_public: false }),
  e2eScopeRepository: repository
});
const decision: Promise<boolean> = gate('comment');
void [formatted, gesture, mediaUrl, focusIndex, html, decision];
// @ts-expect-error manager is a boolean policy flag
getChannelTabs({ manager: 'yes' });
// @ts-expect-error tab navigation requires a numeric index
getChannelTabFocusIndex('0', 'ArrowRight', 4);
