import {
  canManageSettings, canModerateMembers, canRemoveMember,
  normalizeMemberRole, type MemberRole
} from '../../src/domain/membership.ts';
const role: MemberRole = normalizeMemberRole('moderator');
const canModerate: boolean = canModerateMembers(role);
const canManage: boolean = canManageSettings('owner');
const canRemove: boolean = canRemoveMember({ actorRole: 'owner', targetRole: 'member' });
void canModerate; void canManage; void canRemove;
// @ts-expect-error arbitrary role strings are not valid membership roles
const invalidRole: MemberRole = 'superadmin';
void invalidRole;
