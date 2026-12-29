import { FeedPostCommandService } from '../application/feed-post-command-service.js';

type FeedServiceOptions = NonNullable<ConstructorParameters<typeof FeedPostCommandService>[0]>;
type FeedSurfaceWindow = NonNullable<FeedServiceOptions['windowRef']> & {
  __RIM_FEED_PUBLISHER?: FeedPostCommandService;
};
export interface FeedSurfaceContainer {
  value?: (key: 'feedPublisher', value: FeedPostCommandService) => unknown;
}
export interface FeedSurfaceLifecycle {
  add?: (dispose: () => void) => unknown;
}
export type FeedSurfaceOptions = Omit<FeedServiceOptions, 'windowRef'> & {
  readonly container?: FeedSurfaceContainer | null;
  readonly lifecycle?: FeedSurfaceLifecycle | null;
  readonly windowRef?: FeedSurfaceWindow | null;
};

export function bindFeedSurface({
  client,
  getUser,
  notify,
  logger,
  container,
  lifecycle,
  documentRef = globalThis.document,
  windowRef = globalThis.window as FeedSurfaceWindow,
  maxFiles,
  maxFileBytes
}: FeedSurfaceOptions = {}) {
  const win = windowRef as FeedSurfaceWindow;
  const publisher = new FeedPostCommandService({
    client, getUser, notify, logger, documentRef, windowRef: win, maxFiles, maxFileBytes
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
