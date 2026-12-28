import { ProfileRepository, type ProfileRepositoryClient, type ProfileRow } from '../../src/infrastructure/supabase/profile-repository.ts';
import { GroupRepository, type GroupRepositoryClient } from '../../src/infrastructure/supabase/group-repository.ts';

const profileClient: ProfileRepositoryClient = {
  from: () => ({
    select() { return this; },
    in() { return this; },
    eq() { return this; },
    maybeSingle: async () => ({ data: { id: 'u1', username: 'alpha' }, error: null }),
    then(resolve, reject) { return Promise.resolve({ data: [] as ProfileRow[], error: null }).then(resolve, reject); }
  })
};
const groupClient: GroupRepositoryClient = {
  from: () => ({
    select() { return this; },
    eq() { return this; },
    in() { return this; },
    order() { return this; },
    single: async () => ({ data: { id: 'g1', title: 'Group', description: null, is_private: true, created_by: 'u1', avatar_path: null, type: 'group', e2e_mode: 'off', e2e_epoch: 0, e2e_protocol: null }, error: null }),
    maybeSingle: async () => ({ data: { user_id: 'u1', role: 'owner', joined_at: null }, error: null }),
    then(resolve, reject) { return Promise.resolve({ data: [], error: null }).then(resolve, reject); }
  }),
  rpc: async () => ({ data: 'INVITE', error: null })
};
const profiles = new ProfileRepository(profileClient);
const groups = new GroupRepository(groupClient);
void profiles.getByIds(['u1']);
void profiles.getByUsername('@alpha');
void groups.getSettingsProjection('g1', 'u1');
// @ts-expect-error repository ids are string identifiers, not numeric values.
void groups.getSettingsProjection(42, 'u1');
