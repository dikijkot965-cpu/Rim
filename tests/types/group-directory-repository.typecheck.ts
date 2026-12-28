import {
  GroupDirectoryRepository,
  type GroupDirectoryRpcClient,
  type GroupDirectoryResult
} from '../../src/infrastructure/supabase/group-directory-repository.ts';

const client: GroupDirectoryRpcClient = {
  rpc: async (_name, _args) => ({ data: [{ id: 'group-1', title: 'Клуб' }], error: null })
};
const repository = new GroupDirectoryRepository(client, { limit: 50 });
const result: Promise<GroupDirectoryResult> = repository.getDirectory('user-1', { search: 'клуб', offset: 10 });
void result;
// @ts-expect-error group directory limit must be numeric.
new GroupDirectoryRepository(client, { limit: '100' });
