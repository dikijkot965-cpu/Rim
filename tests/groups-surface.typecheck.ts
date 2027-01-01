import { bindGroupsSurface } from '../src/composition/groups-surface.ts';
import type { BindGroupsSurfaceOptions, GroupSurfaceContainer, GroupSurfaceWindow } from '../src/composition/groups-surface.ts';
import type { GroupSettingsRepository } from '../src/application/group-settings-controller.ts';
import type { GroupDirectoryRepositoryPort } from '../src/application/group-directory-controller.ts';

const container: GroupSurfaceContainer = {
  get(token: string): unknown {
    if (token === 'groupRepository') return {} as GroupSettingsRepository;
    if (token === 'groupDirectoryRepository') return {} as GroupDirectoryRepositoryPort;
    return null;
  },
  value() { return this; }
};
const options: BindGroupsSurfaceOptions = {
  container,
  getUser: () => ({ id: 'user-1' }),
  getConversations: () => [],
  notify: message => void message,
  windowRef: window as GroupSurfaceWindow
};
const binding = bindGroupsSurface(options);
binding.dispose();
// @ts-expect-error a dependency container is required
bindGroupsSurface({});
