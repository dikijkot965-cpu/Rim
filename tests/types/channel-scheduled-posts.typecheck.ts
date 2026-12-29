import { readChannelScheduledPosts, type ChannelScheduledPostsClient } from '../../src/infrastructure/supabase/channel-scheduled-posts.js';

export function verifyScheduledPostsContract(client: ChannelScheduledPostsClient): void {
  void readChannelScheduledPosts(client, 'channel-id', 100);
}
