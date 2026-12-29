import { Err, Ok } from "../../core/result.js";
function clampLimit(value) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return 100;
  return Math.min(200, Math.max(1, Math.trunc(parsed)));
}
function safeQuery(build) {
  return Promise.resolve().then(build).then(
    (result) => Promise.resolve(result),
    (error) => ({ data: null, error })
  ).catch((error) => ({ data: null, error }));
}
async function readChannelScheduledPosts(client, channelId, limit = 100) {
  if (!channelId) return Err(new Error("Channel id is required."));
  const result = await safeQuery(() => client.from("channel_scheduled_posts").select("id,channel_id,author_id,body,media_paths,scheduled_at,status,created_at").eq("channel_id", channelId).eq("status", "scheduled").order("scheduled_at", { ascending: true }).limit(clampLimit(limit)));
  if (result.error) return Err(result.error);
  return Ok(Array.isArray(result.data) ? result.data : []);
}
export {
  readChannelScheduledPosts
};
