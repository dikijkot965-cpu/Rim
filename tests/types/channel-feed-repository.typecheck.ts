import { ChannelFeedRepository, type ChannelFeedClient, type ChannelFeedPost } from '../../src/infrastructure/supabase/channel-feed-repository.js';

declare const client: ChannelFeedClient;
const repository = new ChannelFeedRepository(client, {
  postLimit: 30,
  pollLimit: 20,
  commentLimit: 100
});
const post: ChannelFeedPost = { id: '00000000-0000-4000-8000-000000000001', body: 'typed post' };

void repository.getShell('channel-id', 'user-id');
void repository.signPosts([post]);
void repository.getProfileDetails('channel-id');
void repository.getJoinRequests('channel-id', { limit: 50 });
void repository.reviewJoinRequest('request-id', 'approved');
void repository.getScheduledPosts('channel-id', { limit: 100 });
void repository.schedulePost('channel-id', 'user-id', 'scheduled', '2027-01-01T10:00:00Z');
void repository.cancelScheduledPost('scheduled-id');
void repository.publishScheduledPost('scheduled-id');
void repository.getAdminRoster('channel-id', { limit: 100 });
void repository.getAdminActionLog('channel-id', { limit: 50 });
void repository.logAdminAction('channel-id', 'user-id', 'member.updated');
void repository.searchPosts('channel-id', 'search');
void repository.getChannelAssets('channel-id');
void repository.updatePost('post-id', 'updated');
void repository.deletePost('post-id');
void repository.pinPost('post-id', true);
void repository.getOlderPosts('channel-id', {
  created_at: '2026-12-30T00:00:00.000Z',
  id: '00000000-0000-4000-8000-000000000001'
});
void repository.getEnrichment({ postIds: ['post-id'], pollIds: ['poll-id'], authorIds: ['user-id'] });
void repository.getComments('post-id');
