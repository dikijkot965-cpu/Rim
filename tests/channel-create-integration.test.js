import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
test('group and channel creation use one shared surface and one delegated modal owner', () => {
  const app = readFileSync(join(root, 'src/app.js'), 'utf8');
  const community = readFileSync(join(root, 'src/composition/community-creation-surface.js'), 'utf8');
  const channels = readFileSync(join(root, 'src/composition/channels-surface.js'), 'utf8');
  assert.match(app, /bindCommunityCreationSurface/);
  assert.match(community, /channelCommands/);
  assert.match(community, /modalRoot\\?\\.addEventListener\\?\\.\\('click', onClick\\)/);
  assert.match(community, /data-rim-community-submit/);
  assert.doesNotMatch(channels, /rimCreateChannel|data-rim-channel-create-submit/);
});
