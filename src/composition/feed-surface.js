import { FeedPostCommandService } from '../application/feed-post-command-service.js';

export function bindFeedSurface({ client, getUser, notify, logger, container, lifecycle, documentRef = globalThis.document, windowRef = globalThis.window } = {}) {
  const win = windowRef;
  const publisher = new FeedPostCommandService({
    client, getUser, notify, logger, documentRef, windowRef
  });
  container?.value?.('feedPublisher', publisher);
  const previous = win.__RIM_FEED_PUBLISHER;
  win.__RIM_FEED_PUBLISHER = publisher;
  lifecycle?.add?.(() => {
    if (win.__RIM_FEED_PUBLISHER === publisher) {
      if (previous) win.__RIM_FEED_PUBLISHER = previous;
      else delete win.__RIM_FEED_PUBLISHER;
    }
  });
  logger?.info?.('composition.feedSurface.bound', {});
  return { publisher };
}
