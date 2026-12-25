import {
  CHANNEL_MEMBER_ROLES, canPublishToChannel, normalizeChannelHandle,
  normalizeChannelPostBody, normalizeChannelTitle, type ChannelMemberRole,
  type ValidationResult
} from '../../src/domain/channel.ts';
const role: ChannelMemberRole = CHANNEL_MEMBER_ROLES.ADMIN;
const title: ValidationResult<string> = normalizeChannelTitle('RIM');
const handle: ValidationResult<string> = normalizeChannelHandle('@rim_news');
const body: ValidationResult<string> = normalizeChannelPostBody('post');
const canPublish: boolean = canPublishToChannel({ role, isOwner: false });
void title; void handle; void body; void canPublish;
// @ts-expect-error channel roles are a closed union
const invalidRole: ChannelMemberRole = 'publisher';
void invalidRole;
