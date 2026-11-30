import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
test('one shared community surface delegates to the existing group and channel command adapters', () => {
  const app = readFileSync(join(root, 'src/app.js'), 'utf8');
  const groups = readFileSync(join(root, 'src/composition/groups-surface.js'), 'utf8');
  const channels = readFileSync(join(root, 'src/composition/channels-surface.js'), 'utf8');
  const community = readFileSync(join(root, 'src/composition/community-creation-surface.js'), 'utf8');
  assert.match(app, /bindCommunityCreationSurface/);
  assert.match(community, /groupCommands/);
  assert.match(community, /channelCommands/);
  assert.doesNotMatch(groups, /rimCreateGroup|data-rim-group-create-submit/);
  assert.doesNotMatch(channels, /rimCreateChannel|data-rim-channel-create-submit/);
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  assert.equal(pkg.version, '4.1.8-iteration.199');
});
