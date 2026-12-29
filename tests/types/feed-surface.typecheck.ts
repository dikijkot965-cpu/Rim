import { bindFeedSurface, type FeedSurfaceOptions } from '../../src/composition/feed-surface.ts';

const options: FeedSurfaceOptions = {
  windowRef: {} as NonNullable<FeedSurfaceOptions['windowRef']>,
  container: { value: (key, publisher) => void [key, publisher] },
  lifecycle: { add: dispose => void dispose }
};
const binding = bindFeedSurface(options);
void binding.publisher.publishFromComposer();
