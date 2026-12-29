import {
  readOlderChannelPosts,
  searchChannelPosts,
  type ChannelPostSearchClient,
  type SignChannelPostMedia
} from '../../src/infrastructure/supabase/channel-posts-search-read-model.js';

export function verifyChannelPostSearchContract(client: ChannelPostSearchClient, sign: SignChannelPostMedia): void {
  void searchChannelPosts(client, 'channel-id', 'query', 50, sign);
  void readOlderChannelPosts(client, 'channel-id', {
    created_at: '2026-01-01T00:00:00.000Z',
    id: '00000000-0000-4000-8000-000000000001'
  }, 50, 30, sign);
}
