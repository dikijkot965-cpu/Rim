import { Err, Ok } from "../../core/result.js";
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
async function readChannelComments(client, postId, limit) {
  if (!postId) return Err(new Error("Comments require a post id."));
  const commentsResult = await safeQuery(() => client.from("channel_post_comments").select("id,post_id,author_id,body,reply_to_comment_id,created_at").eq("post_id", postId).order("created_at", { ascending: true }).limit(limit));
  if (commentsResult.error) return Err(commentsResult.error);
  const comments = rows(commentsResult.data);
  const authorIds = uniqueIds(comments.map((row) => row.author_id));
  let profileById = /* @__PURE__ */ Object.create(null);
  if (authorIds.length) {
    const profilesResult = await safeQuery(() => client.from("profiles").select("id,username,display_name,avatar_url").in("id", authorIds));
    if (profilesResult.error) return Err(profilesResult.error);
    profileById = /* @__PURE__ */ Object.create(null);
    for (const profile of rows(profilesResult.data)) {
      const id = profile.id;
      if (typeof id === "string" || typeof id === "number") profileById[String(id)] = profile;
    }
  }
  return Ok({ comments, profileById });
}
export {
  readChannelComments
};
