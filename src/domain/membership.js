const ADMIN_ROLES = /* @__PURE__ */ new Set(["owner", "admin"]);
const MOD_ROLES = /* @__PURE__ */ new Set(["owner", "admin", "moderator"]);
function normalizeMemberRole(role = "member") {
  const r = String(role ?? "member").trim().toLowerCase();
  if (["owner", "admin", "moderator", "editor", "member", "reader"].includes(r)) return r;
  return "member";
}
function canModerateMembers(role) {
  return MOD_ROLES.has(normalizeMemberRole(role));
}
function canManageSettings(role) {
  return ADMIN_ROLES.has(normalizeMemberRole(role));
}
function canRemoveMember({
  actorRole,
  targetRole,
  actorId,
  targetId
} = {}) {
  if (actorId && targetId && String(actorId) === String(targetId)) return false;
  const actor = normalizeMemberRole(actorRole);
  const target = normalizeMemberRole(targetRole);
  if (!canModerateMembers(actor)) return false;
  if (target === "owner") return false;
  if (target === "admin" && actor !== "owner") return false;
  return true;
}
export {
  canManageSettings,
  canModerateMembers,
  canRemoveMember,
  normalizeMemberRole
};
