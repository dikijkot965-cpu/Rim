import { FeedPostCommandService } from '../../src/application/feed-post-command-service.ts';

const service = new FeedPostCommandService({
  client: { from: () => ({}) },
  getUser: () => ({ id: 'user-1' }),
  notify: (message: string) => { void message; },
  maxFiles: 5,
  maxFileBytes: 1024
});

const publication = service.publishFromComposer();
const expected: Promise<
  | Readonly<{ ok: true; value: { id: string; mediaCount: number } }>
  | Readonly<{ ok: false; error: Error }>
> = publication;
void expected;
