import {
  bindCommunityCreationSurface,
  type CommunityCreationSurfaceOptions,
  type CommunityCreationWindow
} from '../../src/composition/community-creation-surface.ts';
import type {
  GroupCreationCommand,
  ChannelCreationCommand
} from '../../src/application/community-creation-service.ts';

const groups: GroupCreationCommand = {
  create: async options => ({ id: options.memberUsernames.length })
};
const channels: ChannelCreationCommand = {
  create: async options => ({ public: options.isPublic, secret: options.isSecret })
};
const windowPort: CommunityCreationWindow = {
  showModal: html => html.length,
  closeModal: () => undefined
};
const options: CommunityCreationSurfaceOptions = {
  groupCommands: groups,
  channelCommands: channels,
  notify: message => message.length,
  logger: { info: (event, details) => event + String(details ?? '') },
  container: { value: (key, value) => value },
  lifecycle: { add: cleanup => cleanup },
  documentRef: null,
  windowRef: windowPort
};
bindCommunityCreationSurface(options);

// @ts-expect-error A group command must accept the service's complete command contract.
const invalidGroups: GroupCreationCommand = { create: async (options: { id: number }) => options.id };
// @ts-expect-error Modal markup is always text.
const invalidWindow: CommunityCreationWindow = { showModal: (html: number) => html };
void invalidGroups;
void invalidWindow;
