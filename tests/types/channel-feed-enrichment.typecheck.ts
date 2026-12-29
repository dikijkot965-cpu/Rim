import { readChannelFeedEnrichment, type ChannelFeedEnrichmentClient } from '../../src/infrastructure/supabase/channel-feed-enrichment.js';

export function verifyChannelFeedEnrichmentContract(client: ChannelFeedEnrichmentClient): void {
  void readChannelFeedEnrichment(client, { postIds: ['post-id'], pollIds: ['poll-id'], authorIds: ['user-id'] });
}
