import { GroupCommandService } from '../src/application/group-command-service.ts';
import type { GroupCommandServiceOptions, GroupSupabaseClient } from '../src/application/group-command-service.ts';

const client = {} as GroupSupabaseClient;
const options: GroupCommandServiceOptions = {
  client,
  getUser: () => ({ id: 'user-1' }),
  getConversations: () => [{ id: 'group-1' }]
};
const service = new GroupCommandService(options);

void service.create({ title: 'Typed group', memberUsernames: ['member'], isSecret: true });
void service.saveSettings('group-1', { title: 'Updated', description: 'Details', isPrivate: true });
void service.removeMember('group-1', 'user-2', { skipConfirm: true });
void service.transferOwner('group-1', '@member', { skipConfirm: true });
// @ts-expect-error confirmation options must remain boolean
void service.leave('group-1', { skipConfirm: 'yes' });
