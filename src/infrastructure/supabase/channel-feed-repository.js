(run npm run sync:typescript)
import { Err, Ok } from "../../core/result.js";
import { readChannelProfileDetails } from "./channel-profile-details.js";
import { readChannelFeedEnrichment } from "./channel-feed-enrichment.js";
import { readChannelAdminActionLog, readChannelAdminRoster, readChannelJoinRequests } from "./channel-admin-read-model.js";
import { readChannelComments } from "./channel-comments-read-model.js";
import { readChannelScheduledPosts } from "./channel-scheduled-posts.js";
import { readOlderChannelPosts, searchChannelPosts } from "./channel-posts-search-read-model.js";
import { escapeChannelSearchPattern } from "./channel-posts-search-read-model.js";
const DEFAULT_POST_LIMIT = 30;
const DEFAULT_POLL_LIMIT = 20;
const DEFAULT_COMMENT_LIMIT = 100;
const SIGNED_MEDIA_URL_TTL_SECONDS = 1800;
const safeOptionalQuery = (build) => Promise.resolve().then(build).catch((error) => ({ data: null, error }));
async function signPostMedia(client, posts) {
  const paths = [...new Set((posts || []).flatMap((post) => [
    post?.image_path,
    ...Array.isArray(post?.media_items) ? post.media_items.map((item) => item?.path) : []
  ]).filter((path) => typeof path === "string" && path.length > 0))];
  const signedByPath = /* @__PURE__ */ new Map();
  const batches = [];
  for (let offset = 0; offset < paths.length; offset += 100) batches.push(paths.slice(offset, offset + 100));
  for (let offset = 0; offset < batches.length; offset += 4) {
    await Promise.all(batches.slice(offset, offset + 4).map(async (batch) => {
      try {
        const result = await client.storage.from("chat-files").createSignedUrls(batch, SIGNED_MEDIA_URL_TTL_SECONDS);
        for (const item of result?.data || []) {
          if (item?.path && item?.signedUrl) signedByPath.set(item.path, item.signedUrl);
        }
      } catch {
      }
    }));
  }
  for (const post of posts || []) {
    post.image_url = post.image_path ? signedByPath.get(post.image_path) || "" : "";
    if (Array.isArray(post.media_items)) {
      post.media_items = post.media_items.map((item) => ({
        ...item,
        media_url: item?.path ? signedByPath.get(item.path) || "" : ""
      }));
    } else {
      post.media_items = [];
    }
  }
  return signedByPath;
}
class ChannelFeedRepository {
  client;
  postLimit;
  pollLimit;
  commentLimit;
  constructor(client, {
    postLimit = DEFAULT_POST_LIMIT,
    pollLimit = DEFAULT_POLL_LIMIT,
    commentLimit = DEFAULT_COMMENT_LIMIT
  } = {}) {
    this.client = client;
    this.postLimit = clamp(postLimit, 1, 100, DEFAULT_POST_LIMIT);
    this.pollLimit = clamp(pollLimit, 1, 50, DEFAULT_POLL_LIMIT);
    this.commentLimit = clamp(commentLimit, 1, 200, DEFAULT_COMMENT_LIMIT);
  }
  async getShell(channelId, userId) {
    if (!channelId) return Err(new Error("Channel feed requires a channel id."));
    if (!userId) return Err(new Error("Channel feed requires an authenticated user."));
    const channelResult = await this.client.from("channels").select("id,title,description,username,is_public,owner_id,avatar_path,created_at,discussion_conversation_id,e2e_mode,e2e_epoch,e2e_protocol").eq("id", channelId).maybeSingle();
    if (channelResult.error) return Err(channelResult.error);
    if (!channelResult.data) return Err(new Error("\u041A\u0430\u043D\u0430\u043B \u043D\u0435 \u043D\u0430\u0439\u0434\u0435\u043D."));
    const channel = channelResult.data;
    const [membershipResult, postsResult, pollsResult, pinnedResult, avatarResult, membersCountResult, managersCountResult] = await Promise.all([
      this.client.from("channel_members").select("role").eq("channel_id", channelId).eq("user_id", userId).maybeSingle(),
      this.client.from("channel_posts").select("id,channel_id,author_id,body,image_path,media_items,created_at,edited_at,is_pinned,pinned_at,pinned_by").eq("channel_id", channelId).order("created_at", { ascending: false }).order("id", { ascending: false }).limit(this.postLimit),
      safeOptionalQuery(() => this.client.from("channel_polls").select("id,channel_id,question,options,is_closed,created_at").eq("channel_id", channelId).order("created_at", { ascending: false }).limit(this.pollLimit)),
      safeOptionalQuery(() => this.client.from("channel_posts").select("id,channel_id,author_id,body,image_path,media_items,created_at,edited_at,is_pinned,pinned_at,pinned_by").eq("channel_id", channelId).eq("is_pinned", true).order("pinned_at", { ascending: false }).order("id", { ascending: false }).limit(5)),
      channel.avatar_path ? Promise.resolve().then(() => this.client.storage.from("avatars").createSignedUrl(channel.avatar_path, 1800)).catch(() => ({ data: null, error: null })) : Promise.resolve({ data: null, error: null }),
      safeOptionalQuery(() => this.client.from("channel_members").select("user_id", { count: "exact", head: true }).eq("channel_id", channelId)),
      safeOptionalQuery(() => this.client.from("channel_members").select("user_id", { count: "exact", head: true }).eq("channel_id", channelId).in("role", ["admin", "moderator"]))
    ]);
    if (membershipResult.error) return Err(membershipResult.error);
    if (postsResult.error) return Err(postsResult.error);
    const degraded = [];
    if (pollsResult.error) degraded.push({ component: "polls", message: pollsResult.error.message || String(pollsResult.error) });
    if (pinnedResult.error) degraded.push({ component: "pinned-posts", message: pinnedResult.error.message || String(pinnedResult.error) });
    if (membersCountResult.error) degraded.push({ component: "member-count", message: membersCountResult.error.message || String(membersCountResult.error) });
    if (managersCountResult.error) degraded.push({ component: "manager-count", message: managersCountResult.error.message || String(managersCountResult.error) });
    const avatarUrl = avatarResult?.data?.signedUrl || "";
    const membership = membershipResult.data || null;
    const posts = Array.isArray(postsResult.data) ? postsResult.data : [];
    const polls = !pollsResult.error && Array.isArray(pollsResult.data) ? pollsResult.data : [];
    const pinnedPosts = !pinnedResult.error && Array.isArray(pinnedResult.data) ? pinnedResult.data : [];
    for (const post of [...posts, ...pinnedPosts]) {
      post.image_url = "";
      post.media_items = Array.isArray(post.media_items) ? post.media_items.map((item) => ({ ...item, media_url: "" })) : [];
    }
    return Ok({
      channel,
      membership,
      posts,
      hasMorePosts: posts.length === this.postLimit,
      polls,
      pinnedPosts,
      degraded,
      memberCount: !membersCountResult.error ? membersCountResult.count || 0 : 0,
      managerCount: !managersCountResult.error ? managersCountResult.count || 0 : 0,
      avatarUrl,
      joined: !!membership,
      role: membership?.role || ""
    });
  }
  async signPosts(posts) {
    const rows = Array.isArray(posts) ? posts : [];
    try {
      await signPostMedia(this.client, rows);
      return Ok(rows);
    } catch (error) {
      return Err(error);
    }
  }
  async getProfileDetails(channelId) {
    return readChannelProfileDetails(this.client, channelId);
  }
  async getJoinRequests(channelId, options = {}) {
    return readChannelJoinRequests(this.client, channelId, options);
  }
  async reviewJoinRequest(requestId, decision) {
    if (!requestId || !["approved", "rejected"].includes(decision)) return Err(new Error("Invalid join request decision."));
    const result = await this.client.rpc("rim_channel_review_join_request", {
      p_request_id: requestId,
      p_decision: decision
    });
    return result.error ? Err(result.error) : Ok(result.data === true);
  }
  async getScheduledPosts(channelId, { limit = 100 } = {}) {
    return readChannelScheduledPosts(this.client, channelId, limit);
  }
  async schedulePost(channelId, authorId, body, scheduledAt) {
    const text = String(body || "").trim();
    const date = new Date(scheduledAt);
    if (!channelId || !authorId || !text) return Err(new Error("\u0414\u043E\u0431\u0430\u0432\u044C\u0442\u0435 \u0442\u0435\u043A\u0441\u0442 \u043F\u0443\u0431\u043B\u0438\u043A\u0430\u0446\u0438\u0438."));
    if (!Number.isFinite(date.getTime()) || date.getTime() < Date.now() + 6e4) return Err(new Error("\u0412\u044B\u0431\u0435\u0440\u0438\u0442\u0435 \u0432\u0440\u0435\u043C\u044F \u043C\u0438\u043D\u0438\u043C\u0443\u043C \u0447\u0435\u0440\u0435\u0437 \u043C\u0438\u043D\u0443\u0442\u0443."));
    const result = await this.client.from("channel_scheduled_posts").insert({
      channel_id: channelId,
      author_id: authorId,
      body: text,
      media_paths: [],
      scheduled_at: date.toISOString(),
      status: "scheduled"
    }).select().single();
    return result.error ? Err(result.error) : Ok(result.data);
  }
  async cancelScheduledPost(id) {
    if (!id) return Err(new Error("Scheduled post id is required."));
    const result = await this.client.from("channel_scheduled_posts").delete().eq("id", id).eq("status", "scheduled").select("id").maybeSingle();
    if (result.error) return Err(result.error);
    return result.data ? Ok(true) : Err(new Error("\u041F\u0443\u0431\u043B\u0438\u043A\u0430\u0446\u0438\u044F \u0443\u0436\u0435 \u043E\u0431\u0440\u0430\u0431\u043E\u0442\u0430\u043D\u0430 \u0438\u043B\u0438 \u043D\u0435\u0434\u043E\u0441\u0442\u0443\u043F\u043D\u0430."));
  }
  async publishScheduledPost(id) {
    if (!id) return Err(new Error("Scheduled post id is required."));
    const result = await this.client.rpc("rim_channel_publish_scheduled", { p_scheduled_id: id });
    if (result.error) return Err(result.error);
    return result.data ? Ok({ id: result.data }) : Err(new Error("\u041E\u0442\u043B\u043E\u0436\u0435\u043D\u043D\u0430\u044F \u043F\u0443\u0431\u043B\u0438\u043A\u0430\u0446\u0438\u044F \u043D\u0435 \u043D\u0430\u0439\u0434\u0435\u043D\u0430 \u0438\u043B\u0438 \u0443\u0436\u0435 \u043E\u0431\u0440\u0430\u0431\u043E\u0442\u0430\u043D\u0430."));
  }
  async getAdminRoster(channelId, options = {}) {
    return readChannelAdminRoster(this.client, channelId, options);
  }
  async getAdminActionLog(channelId, options = {}) {
    return readChannelAdminActionLog(this.client, channelId, options);
  }
  async logAdminAction(channelId, actorId, action, targetType = "", targetId = "", details = {}) {
    const safeDetails = details && typeof details === "object" && !Array.isArray(details) ? details : {};
    if (!channelId || !actorId || !/^[a-z][a-z0-9_.-]{0,79}$/.test(String(action || ""))) {
      return Err(new Error("Invalid channel audit event."));
    }
    const result = await this.client.from("channel_admin_action_log").insert({
      channel_id: channelId,
      actor_id: actorId,
      action: String(action),
      target_type: String(targetType || "").slice(0, 40),
      target_id: String(targetId || "").slice(0, 160),
      details: safeDetails
    }).select("id").single();
    return result.error ? Err(result.error) : Ok(result.data);
  }
  async searchPosts(channelId, query, { limit = 50 } = {}) {
    return searchChannelPosts(this.client, channelId, query, limit, (posts) => signPostMedia(this.client, posts));
  }
  async getChannelAssets(channelId, { limit = 60 } = {}) {
    if (!channelId) return Err(new Error("Channel assets require a channel id."));
    const result = await this.client.from("channel_posts").select("id,body,image_path,media_items,created_at").eq("channel_id", channelId).order("created_at", { ascending: false }).limit(clamp(limit, 1, 100, 60));
    if (result.error) return Err(result.error);
    const rows = Array.isArray(result.data) ? result.data : [];
    const urls = await signPostMedia(this.client, rows);
    const links = [];
    for (const row of rows) {
      const matches = String(row.body || "").match(/https?:\/\/[^\s<>"']+/g) || [];
      for (const url of matches) links.push({ url, postId: row.id, created_at: row.created_at });
    }
    return Ok({
      media: rows.flatMap((row) => {
        const items = Array.isArray(row.media_items) && row.media_items.length ? row.media_items : row.image_path ? [{ kind: "photo", path: row.image_path, media_url: urls.get(row.image_path) || "" }] : [];
        return items.map((item) => ({ ...item, post_id: row.id, created_at: row.created_at, media_url: item.media_url || (item.path ? urls.get(item.path) : "") || "" }));
      }),
      links: links.slice(0, 100)
    });
  }
  async updatePost(postId, body) {
    const text = String(body || "").trim();
    if (!postId || !text || text.length > 8e3) return Err(new Error("\u041F\u0443\u0431\u043B\u0438\u043A\u0430\u0446\u0438\u044F \u0434\u043E\u043B\u0436\u043D\u0430 \u0441\u043E\u0434\u0435\u0440\u0436\u0430\u0442\u044C \u043E\u0442 1 \u0434\u043E 8000 \u0441\u0438\u043C\u0432\u043E\u043B\u043E\u0432."));
    const result = await this.client.from("channel_posts").update({ body: text, edited_at: (/* @__PURE__ */ new Date()).toISOString() }).eq("id", postId).select("id,body,edited_at").maybeSingle();
    if (result.error) return Err(result.error);
    return result.data ? Ok(result.data) : Err(new Error("\u041F\u0443\u0431\u043B\u0438\u043A\u0430\u0446\u0438\u044F \u043D\u0435\u0434\u043E\u0441\u0442\u0443\u043F\u043D\u0430 \u0434\u043B\u044F \u0440\u0435\u0434\u0430\u043A\u0442\u0438\u0440\u043E\u0432\u0430\u043D\u0438\u044F."));
  }
  async deletePost(postId) {
    if (!postId) return Err(new Error("Post id is required."));
    const result = await this.client.from("channel_posts").delete().eq("id", postId).select("id").maybeSingle();
    if (result.error) return Err(result.error);
    return result.data ? Ok(true) : Err(new Error("\u041F\u0443\u0431\u043B\u0438\u043A\u0430\u0446\u0438\u044F \u043D\u0435\u0434\u043E\u0441\u0442\u0443\u043F\u043D\u0430 \u0434\u043B\u044F \u0443\u0434\u0430\u043B\u0435\u043D\u0438\u044F."));
  }
  async pinPost(postId, pinned = true) {
    if (!postId) return Err(new Error("postId is required"));
    const response = await this.client.rpc("rim_channel_pin_post", {
      p_post_id: postId,
      p_pinned: pinned === true
    });
    return response.error ? Err(response.error) : Ok(response.data === true);
  }
  async getOlderPosts(channelId, cursor, { limit = this.postLimit } = {}) {
    return readOlderChannelPosts(this.client, channelId, cursor, limit, this.postLimit, (posts) => signPostMedia(this.client, posts));
  }
  async getEnrichment(ids = {}) {
    return readChannelFeedEnrichment(this.client, ids);
  }
  async getComments(postId) {
    return readChannelComments(this.client, postId, this.commentLimit);
  }
}
function clamp(value, min, max, fallback) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, Math.trunc(parsed)));
}
function unique(values) {
  return [...new Set(values.filter((id) => id != null && id !== "").map(String))];
}
export {
  ChannelFeedRepository,
  escapeChannelSearchPattern
};

2026-12-30T05:57:01.8977674Z
