import { GroupSettingsController, renderGroupSettingsModal } from '../src/application/group-settings-controller.ts';
import type { GroupSettingsProjection, GroupSettingsRepository } from '../src/application/group-settings-controller.ts';
import { Ok } from '../src/core/result.ts';

const projection: GroupSettingsProjection = {
  group: { id: 'group-1', title: 'Group', is_private: true },
  members: [{ user_id: 'owner-1', role: 'owner' }],
  profileById: { 'owner-1': { username: 'owner' } },
  isCreator: true,
  isManager: true
};
const repository: GroupSettingsRepository = {
  getSettingsProjection: async () => Ok(projection)
};
const controller = new GroupSettingsController({
  repository,
  getUser: () => ({ id: 'owner-1' }),
  documentRef: document
});
void renderGroupSettingsModal(projection, 'owner-1');
void controller.open('group-1');
controller.dispose();
// @ts-expect-error a repository is required for the read model
new GroupSettingsController({});
