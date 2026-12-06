-- Internal feed moderation queue and ranking configuration are service-managed.
-- RLS already has no client policies; remove the otherwise unnecessary Data API grant.
revoke select on table
  public.rim_feed_moderation_queue,
  public.rim_feed_ranking_config
from authenticated;
