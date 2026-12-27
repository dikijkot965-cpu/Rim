import { ChannelCommandService } from '../src/application/channel-command-service.ts';
import { CHANNEL_MEMBER_ROLES } from '../src/domain/channel.ts';

const service = new ChannelCommandService({
  client: {
    rpc: async () => ({ data: null, error: null }),
    from: () => ({
      update: function () { return this; },
      select: function () { return this; },
      eq: function () { return this; },
      single: async () => ({ data: null, error: null }),
      maybeSingle: async () => ({ data: null, error: null }),
      then: (resolve: (value: { data: unknown; error: null }) => unknown) =>
        Promise.resolve({ data: null, error: null }).then(resolve)
    }),
    storage: {
      from: () => ({
        upload: async () => ({ error: null }),
        remove: async () => ({ error: null })
      })
    }
  },
  getUser: () => ({ id: 'user-1' }),
  getChannel: () => ({ id: 'channel-1' })
});

void service.moderate('channel-1', 'user-2', 'mute', { skipPrompts: true, durationHours: 24 });
void service.unrestrict('channel-1', 'user-2', 'unban');
void service.setMemberRoleByUsername({ username: 'operator_1', role: CHANNEL_MEMBER_ROLES.ADMIN });
// @ts-expect-error Moderation actions are a closed command union.
void service.moderate('channel-1', 'user-2', 'promote');
// @ts-expect-error Channel roles must come from the domain role constants.
void service.setMemberRoleByUsername({ username: 'operator_1', role: 'owner' });
