import { Err, Ok } from "../../core/result.js";
function clampLimit(value, max, fallback) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(1, Math.trunc(parsed)));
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
async function signMedia(sign, posts) {
  try {
    return await sign(posts);
  } catch (error) {
    return error;
  }
}
function escapeChannelSearchPattern(value) {
  return String(value ?? "").trim().replace(/[\\%_]/g, "\\$&");
}
async function searchChannelPosts(client, channelId, query, limit, sign) {
  const term = String(query ?? "").trim();
  if (!channelId) return Err(new Error("Channel search requires a channel id."));
  if (term.length < 2 || term.length > 80) return Err(new Error("\u041F\u043E\u0438\u0441\u043A\u043E\u0432\u044B\u0439 \u0437\u0430\u043F\u0440\u043E\u0441 \u0434\u043E\u043B\u0436\u0435\u043D \u0441\u043E\u0434\u0435\u0440\u0436\u0430\u0442\u044C \u043E\u0442 2 \u0434\u043E 80 \u0441\u0438\u043C\u0432\u043E\u043B\u043E\u0432."));
  const pattern = "%" + escapeChannelSearchPattern(term) + "%";
  const result = await safeQuery(() => client.from("channel_posts").select("id,channel_id,author_id,body,image_path,media_items,created_at,edited_at,is_pinned,pinned_at,pinned_by").eq("channel_id", channelId).ilike("body", pattern).order("created_at", { ascending: false }).order("id", { ascending: false }).limit(clampLimit(limit, 50, 50)));
  if (result.error) return Err(result.error);
  const posts = rows(result.data);
  if (posts.length) {
    const mediaError = await signMedia(sign, posts);
    if (mediaError instanceof Error) return Err(mediaError);
  }
  return Ok(posts);
}
async function readOlderChannelPosts(client, channelId, cursor, limit, defaultLimit, sign) {
  if (!channelId || !cursor?.created_at || !cursor?.id) {
    return Err(new Error("A valid channel and post cursor are required."));
  }
  const stamp = new Date(cursor.created_at);
  const safeId = String(cursor.id);
  if (!Number.isFinite(stamp.getTime()) || !/^[0-9a-f-]{36}$/i.test(safeId)) {
    return Err(new Error("Invalid channel post cursor."));
  }
  const iso = stamp.toISOString();
  const result = await safeQuery(() => client.from("channel_posts").select("id,channel_id,author_id,body,image_path,created_at,edited_at,is_pinned,pinned_at,pinned_by").eq("channel_id", channelId).or(`created_at.lt.${iso},and(created_at.eq.${iso},id.lt.${safeId})`).order("created_at", { ascending: false }).order("id", { ascending: false }).limit(clampLimit(limit, 100, defaultLimit)));
  if (result.error) return Err(result.error);
  const posts = rows(result.data);
  if (posts.length) {
    const mediaError = await signMedia(sign, posts);
    if (mediaError instanceof Error) return Err(mediaError);
  }
  return Ok(posts);
}
export {
  escapeChannelSearchPattern,
  readOlderChannelPosts,
  searchChannelPosts
};
