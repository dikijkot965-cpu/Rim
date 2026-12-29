import { readChannelComments, type ChannelCommentsReadClient } from '../../src/infrastructure/supabase/channel-comments-read-model.js';

export function verifyChannelCommentsReadContract(client: ChannelCommentsReadClient): void {
  void readChannelComments(client, 'post-id', 100);
}
