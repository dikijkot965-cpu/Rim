import {
  GroupDirectoryController,
  renderPublicGroupDirectory,
  type GroupDirectoryControllerDependencies
} from '../../src/application/group-directory-controller.ts';
import { GroupDirectoryRepository } from '../../src/infrastructure/supabase/group-directory-repository.ts';

const repository = new GroupDirectoryRepository({
  rpc: async () => ({ data: [], error: null })
});
const dependencies: GroupDirectoryControllerDependencies = {
  repository,
  groupCommands: { joinPublic: async () => ({ ok: true }) },
  getUser: () => ({ id: 'user-1' }),
  notify: () => undefined,
  documentRef: { querySelector: () => null },
  windowRef: { showModal: () => true, closeModal: () => undefined }
};
const controller = new GroupDirectoryController(dependencies);
const html: string = renderPublicGroupDirectory([{ id: 'group-1', title: 'Публичная группа' }], new Set(['group-1']), 'публичная');
void controller.open();
void controller.handleClick(new Event('click'));
// @ts-expect-error a group directory join action requires a string user identifier.
void repository.getDirectory(42, { search: '', offset: 0 });
void html;
