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
import {
  escapeHtml,
  getReactionCategory,
  sum
} from '../../src/application/channel-feed-render-utils.ts';
import {
  renderChannelPostMedia,
  type ChannelMediaPost
} from '../../src/application/channel-media-renderer.ts';
import {
  renderChannelPublicationList,
  type ChannelPublicationListOptions
} from '../../src/application/channel-publication-renderer.ts';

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
const escaped: string = escapeHtml('<RIM>');
const reactionCategory = getReactionCategory('😀');
const total: number = sum([{ count: '2' }], 'count');
const mediaPost: ChannelMediaPost = { media_items: [{ kind: 'photo', media_url: '/image.webp' }] };
const mediaMarkup: string = renderChannelPostMedia(mediaPost);
const publicationOptions: ChannelPublicationListOptions = { posts: [{ id: 'post-1', body: 'text' }], manager: true };
const publicationMarkup: string = renderChannelPublicationList(publicationOptions);
void [formatted, gesture, mediaUrl, focusIndex, html, decision, escaped, reactionCategory, total, mediaMarkup, publicationMarkup];
// @ts-expect-error manager is a boolean policy flag
getChannelTabs({ manager: 'yes' });
// @ts-expect-error publication options require an array for posts
renderChannelPublicationList({ posts: 'not-an-array' });
// @ts-expect-error media renderer accepts post records, not arbitrary strings
renderChannelPostMedia('invalid');
// @ts-expect-error tab navigation requires a numeric index
getChannelTabFocusIndex('0', 'ArrowRight', 4);
