import { ChannelCommandService } from '../src/application/channel-command-service.ts';
import { CHANNEL_MEMBER_ROLES } from '../src/domain/channel.ts';

const service = new ChannelCommandService({
  client: {} as never,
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
