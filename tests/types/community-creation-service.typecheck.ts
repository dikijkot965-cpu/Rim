import { CommunityCreationService, type CommunityCreationServiceOptions } from '../../src/application/community-creation-service.ts';
const options: CommunityCreationServiceOptions = {
  groupCommands: { async create(input) { return input.memberUsernames.length; } },
  channelCommands: { async create(input) { return input.username; } }
};
const service = new CommunityCreationService(options);
void service.create({ kind: 'group', visibility: 'secret', title: 'Team', memberUsernames: ['member_1'] });
void service.create();
// @ts-expect-error community kind must be a string
void service.create({ kind: 123 });
