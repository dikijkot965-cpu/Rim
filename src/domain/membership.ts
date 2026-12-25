/**
 * Pure conversation/channel membership rules.
 */
export type MemberRole = 'owner' | 'admin' | 'moderator' | 'editor' | 'member' | 'reader';
const ADMIN_ROLES: ReadonlySet<MemberRole> = new Set(['owner', 'admin']);
const MOD_ROLES: ReadonlySet<MemberRole> = new Set(['owner', 'admin', 'moderator']);
export function normalizeMemberRole(role: unknown = 'member'): MemberRole {
  const r = String(role ?? 'member').trim().toLowerCase();
  if (['owner', 'admin', 'moderator', 'editor', 'member', 'reader'].includes(r)) return r as MemberRole;
  return 'member';
}
export function canModerateMembers(role: unknown): boolean {
  return MOD_ROLES.has(normalizeMemberRole(role));
}
export function canManageSettings(role: unknown): boolean {
  return ADMIN_ROLES.has(normalizeMemberRole(role));
}
export interface RemoveMemberInput {
  readonly actorRole?: unknown;
  readonly targetRole?: unknown;
  readonly actorId?: unknown;
  readonly targetId?: unknown;
}
export function canRemoveMember({
  actorRole,
  targetRole,
  actorId,
  targetId
}: RemoveMemberInput = {}): boolean {
  if (actorId && targetId && String(actorId) === String(targetId)) return false;
  const actor = normalizeMemberRole(actorRole);
  const target = normalizeMemberRole(targetRole);
  if (!canModerateMembers(actor)) return false;
  if (target === 'owner') return false;
  if (target === 'admin' && actor !== 'owner') return false;
  return true;
}
