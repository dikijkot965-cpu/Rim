import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
test('channels composition preserves controller graph, fail-closed gate and legacy bridge routes', async () => {
  const source = await readFile(new URL('../src/composition/channels-surface.ts', import.meta.url), 'utf8');
  const order = ['new ChannelDirectoryController', 'new ChannelFeedController', 'new ChannelSettingsController', 'new ChannelCommandService', 'new ChannelCreateController'];
  for (let index = 1; index < order.length; index++) assert.ok(source.indexOf(order[index - 1]) < source.indexOf(order[index]));
  assert.match(source, /createChannelPlaintextGate/);
  assert.match(source, /__rimCanPerformPlaintextChannelOperation/);
  assert.match(source, /rimOpenChannelInviteCreator/);
  assert.match(source, /rimJoinChannelByInvite/);
  assert.match(source, /channelSettings\.dispose\(\)/);
  assert.match(source, /const loadChannelsWithCreateMount = async/);
  assert.match(source, /win\.loadChannels === loadChannelsWithCreateMount/);
  assert.match(source, /win\.loadChannels = previousLoadChannels/);
  assert.match(source, /win\.rimOpenCreateChannel === openCreateChannel/);
});
