import { Err, Ok } from "../../core/result.js";
function clampLimit(value, max, fallback) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(1, Math.trunc(parsed)));
}
function uniqueIds(values) {
  return [...new Set(values.filter((value) => value != null && value !== "").map(String))];
}
function rows(value) {
  if (!Array.isArray(value)) return [];
  return value.filter(
    (row) => row !== null && typeof row === "object" && !Array.isArray(row)
  );
}
function safeQuery(build) {
  return Promise.resolve().then(build).then(
    (result) => Promise.resolve(result),
    (error) => ({ data: null, error })
  ).catch((error) => ({ data: null, error }));
}
async function readProfiles(client, ids) {
  const unique = uniqueIds(ids);
  if (!unique.length) return Ok(/* @__PURE__ */ Object.create(null));
  const result = await safeQuery(() => client.from("profiles").select("id,username,display_name,avatar_url").in("id", unique));
  if (result.error) return Err(result.error);
  const profileById = /* @__PURE__ */ Object.create(null);
  for (const profile of rows(result.data)) {
    const id = profile.id;
    if (typeof id === "string" || typeof id === "number") profileById[String(id)] = profile;
  }
  return Ok(profileById);
}
function attachProfiles(source, profileById, key) {
  return source.map((row) => ({
    ...row,
    profile: profileById[String(row[key])] || {}
  }));
}
async function readChannelJoinRequests(client, channelId, options = {}) {
  if (!channelId) return Err(new Error("Channel id is required."));
  const result = await safeQuery(() => client.from("channel_join_requests").select("id,channel_id,user_id,status,message,created_at").eq("channel_id", channelId).eq("status", "pending").order("created_at", { ascending: true }).limit(clampLimit(options.limit, 200, 100)));
  if (result.error) return Err(result.error);
  const requests = rows(result.data);
  const profiles = await readProfiles(client, requests.map((row) => row.user_id));
  if (!profiles.ok) return Err(profiles.error);
  return Ok(attachProfiles(requests, profiles.value, "user_id"));
}
async function readChannelAdminRoster(client, channelId, options = {}) {
  if (!channelId) return Err(new Error("Channel roster requires a channel id."));
  const result = await safeQuery(() => client.from("channel_members").select("user_id,role,joined_at").eq("channel_id", channelId).order("joined_at", { ascending: false }).limit(clampLimit(options.limit, 200, 100)));
  if (result.error) return Err(result.error);
  const members = rows(result.data);
  const profiles = await readProfiles(client, members.map((row) => row.user_id));
  if (!profiles.ok) return Err(profiles.error);
  return Ok(attachProfiles(members, profiles.value, "user_id"));
}
async function readChannelAdminActionLog(client, channelId, options = {}) {
  if (!channelId) return Err(new Error("Channel audit requires a channel id."));
  const result = await safeQuery(() => client.from("channel_admin_action_log").select("id,channel_id,actor_id,action,target_type,target_id,details,created_at").eq("channel_id", channelId).order("created_at", { ascending: false }).order("id", { ascending: false }).limit(clampLimit(options.limit, 100, 50)));
  if (result.error) return Err(result.error);
  const actions = rows(result.data);
  const profiles = await readProfiles(client, actions.map((row) => row.actor_id).filter(Boolean));
  if (!profiles.ok) return Err(profiles.error);
  return Ok(attachProfiles(actions, profiles.value, "actor_id"));
}
export {
  readChannelAdminActionLog,
  readChannelAdminRoster,
  readChannelJoinRequests
};
