import { Err, Ok } from "../../core/result.js";
function uniqueIds(values) {
  return [...new Set((values || []).filter((value) => typeof value === "string" && value.length > 0))];
}
function safeQuery(build) {
  return Promise.resolve().then(build).then(
    (result) => Promise.resolve(result),
    (error) => ({ data: null, error })
  ).catch((error) => ({ data: null, error }));
}
function rows(value) {
  if (!Array.isArray(value)) return [];
  return value.filter(
    (row) => row !== null && typeof row === "object" && !Array.isArray(row)
  );
}
async function readChannelFeedEnrichment(client, ids = {}) {
  const postIds = uniqueIds(ids.postIds);
  const pollIds = uniqueIds(ids.pollIds);
  const authorIds = uniqueIds(ids.authorIds);
  const [reactions, votes, profiles] = await Promise.all([
    postIds.length ? safeQuery(() => client.from("channel_reactions").select("post_id,user_id,emoji").in("post_id", postIds)) : Promise.resolve({ data: [], error: null }),
    pollIds.length ? safeQuery(() => client.from("channel_poll_votes").select("poll_id,user_id,option_index").in("poll_id", pollIds)) : Promise.resolve({ data: [], error: null }),
    authorIds.length ? safeQuery(() => client.from("profiles").select("id,username,display_name,avatar_url").in("id", authorIds)) : Promise.resolve({ data: [], error: null })
  ]);
  if (reactions.error) return Err(reactions.error);
  if (votes.error) return Err(votes.error);
  if (profiles.error) return Err(profiles.error);
  const profileById = /* @__PURE__ */ Object.create(null);
  for (const profile of rows(profiles.data)) {
    const id = profile.id;
    if (typeof id === "string" || typeof id === "number") profileById[String(id)] = profile;
  }
  return Ok({
    reactions: rows(reactions.data),
    votes: rows(votes.data),
    profileById
  });
}
export {
  readChannelFeedEnrichment
};
