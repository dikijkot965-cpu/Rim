import test from 'node:test';
import assert from 'node:assert/strict';
import { CommunityCreationService } from '../src/application/community-creation-service.js';
const ok = value => ({ ok: true, value });
test('public/private/secret group modes map to the existing atomic group command', async () => {
  const calls = [];
  const service = new CommunityCreationService({ groupCommands: { create: async options => { calls.push(options); return ok({ id: 'g1' }); } } });
  for (const visibility of ['public', 'private', 'secret']) assert.equal((await service.create({ kind: 'group', visibility, title: 'Штаб' })).ok, true);
  assert.deepEqual(calls.map(x => [x.isPublic, x.isSecret]), [[true,false],[false,false],[false,true]]);
});
test('public/private/secret channel modes map to the existing atomic channel command', async () => {
  const calls = [];
  const service = new CommunityCreationService({ channelCommands: { create: async options => { calls.push(options); return ok({ id: 'c1' }); } } });
  for (const visibility of ['public', 'private', 'secret']) assert.equal((await service.create({ kind: 'channel', visibility, title: 'Новости' })).ok, true);
  assert.deepEqual(calls.map(x => [x.isPublic, x.isSecret]), [[true,false],[false,false],[false,true]]);
});
test('group invites are normalized, validated, deduplicated and bounded', async () => {
  let received;
  const service = new CommunityCreationService({ groupCommands: { create: async options => { received = options; return ok(true); } } });
  assert.equal((await service.create({ kind: 'group', title: 'Команда', memberUsernames: ['@Alice_1','alice_1'] })).ok, true);
  assert.deepEqual(received.memberUsernames, ['alice_1']);
  assert.equal((await service.create({ kind: 'group', title: 'Команда', memberUsernames: ['bad username'] })).ok, false);
  assert.equal((await service.create({ kind: 'group', title: 'Команда', memberUsernames: Array.from({length:50},(_,i)=>'user_'+i) })).ok, false);
});
test('channel username validation follows the shared production 3–32 character rule', async () => {
  let received;
  const service = new CommunityCreationService({ channelCommands: { create: async options => { received = options; return ok(true); } } });
  assert.equal((await service.create({ kind: 'channel', title: 'Новости', username: '@rim_news' })).ok, true);
  assert.equal(received.username, 'rim_news');
  assert.equal((await service.create({ kind: 'channel', title: 'Новости', username: 'a'.repeat(32) })).ok, true);
  assert.equal(received.username, 'a'.repeat(32));
  assert.equal((await service.create({ kind: 'channel', title: 'Новости', username: 'a'.repeat(33) })).ok, false);
});
test('unknown entity types and access modes are rejected before reaching RPC adapters', async () => {
  let called = false;
  const service = new CommunityCreationService({ groupCommands: { create: async () => { called=true; return ok(true); } }, channelCommands: { create: async () => { called=true; return ok(true); } } });
  assert.equal((await service.create({ kind: 'invalid', visibility: 'secret' })).ok, false);
  assert.equal((await service.create({ kind: 'group', visibility: 'unknown' })).ok, false);
  assert.equal(called, false);
});
