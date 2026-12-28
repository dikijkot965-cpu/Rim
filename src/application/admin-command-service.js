import { Err, Ok } from "../core/result.js";
class AdminCommandService {
  client;
  getUser;
  canManage;
  notify;
  document;
  confirm;
  logger;
  inFlight;
  constructor({
    client,
    getUser,
    canManage = () => false,
    notify = () => {
    },
    documentRef = globalThis.document,
    confirm = globalThis.confirm?.bind(globalThis),
    logger = null
  } = {}) {
    this.client = client;
    this.getUser = getUser;
    this.canManage = canManage;
    this.notify = notify;
    this.document = documentRef;
    this.confirm = confirm || (() => false);
    this.logger = logger;
    this.inFlight = /* @__PURE__ */ new Set();
  }
  async exclusive(key, operation) {
    if (this.inFlight.has(key)) return Err(new Error("\u041E\u043F\u0435\u0440\u0430\u0446\u0438\u044F \u0443\u0436\u0435 \u0432\u044B\u043F\u043E\u043B\u043D\u044F\u0435\u0442\u0441\u044F."));
    this.inFlight.add(key);
    try {
      return await operation();
    } catch (error) {
      return Err(error);
    } finally {
      this.inFlight.delete(key);
    }
  }
  #requireAdmin() {
    const user = this.getUser?.();
    if (!user?.id) return Err(new Error("\u0421\u043D\u0430\u0447\u0430\u043B\u0430 \u0432\u043E\u0439\u0434\u0438\u0442\u0435 \u0432 \u0430\u043A\u043A\u0430\u0443\u043D\u0442."));
    if (!this.canManage()) return Err(new Error("\u0414\u043E\u0441\u0442\u0443\u043F \u0437\u0430\u043A\u0440\u044B\u0442: \u0442\u0440\u0435\u0431\u0443\u0435\u0442\u0441\u044F \u0440\u043E\u043B\u044C superadmin."));
    if (!this.client) return Err(new Error("\u0410\u0434\u043C\u0438\u043D\u0438\u0441\u0442\u0440\u0430\u0442\u0438\u0432\u043D\u044B\u0439 \u0441\u0435\u0440\u0432\u0438\u0441 \u0432\u0440\u0435\u043C\u0435\u043D\u043D\u043E \u043D\u0435\u0434\u043E\u0441\u0442\u0443\u043F\u0435\u043D."));
    return Ok({ user, client: this.client });
  }
  async toggleAds(enabled) {
    const admin = this.#requireAdmin();
    if (!admin.ok) return admin;
    return this.exclusive("admin-toggle-ads", async () => {
      const { error } = await admin.value.client.from("rim_platform_settings").update({
        ads_enabled: !!enabled,
        updated_by: admin.value.user.id,
        updated_at: (/* @__PURE__ */ new Date()).toISOString()
      }).eq("id", true);
      if (error) return Err(error);
      return Ok(!!enabled);
    });
  }
  async setUserRole(userId, role) {
    const admin = this.#requireAdmin();
    if (!admin.ok) return admin;
    if (!userId) return Err(new Error("\u041D\u0435 \u0443\u043A\u0430\u0437\u0430\u043D \u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u044C."));
    const normalized = String(role || "").trim();
    if (!["user", "moderator", "admin", "superadmin"].includes(normalized)) {
      return Err(new Error("\u041D\u0435\u043A\u043E\u0440\u0440\u0435\u043A\u0442\u043D\u0430\u044F \u0440\u043E\u043B\u044C."));
    }
    return this.exclusive(`admin-role:${userId}`, async () => {
      const { error } = await admin.value.client.rpc("rim_admin_update_user_role", {
        p_user_id: userId,
        p_role: normalized
      });
      if (error) return Err(error);
      return Ok(true);
    });
  }
  async listUsers({ limit = 150, offset = 0 } = {}) {
    const admin = this.#requireAdmin();
    if (!admin.ok) return admin;
    const { data, error } = await admin.value.client.rpc("rim_admin_list_users_v2", {
      p_limit: limit,
      p_offset: offset
    });
    if (error) return Err(error);
    return Ok(data || []);
  }
  async searchUsers(query, { limit = 100 } = {}) {
    const admin = this.#requireAdmin();
    if (!admin.ok) return admin;
    const q = String(query || "").trim().replace(/^@/, "");
    if (q.length < 2) return Err(new Error("\u0412\u0432\u0435\u0434\u0438\u0442\u0435 \u043C\u0438\u043D\u0438\u043C\u0443\u043C \u0434\u0432\u0430 \u0441\u0438\u043C\u0432\u043E\u043B\u0430 \u0434\u043B\u044F \u043F\u043E\u0438\u0441\u043A\u0430."));
    const { data, error } = await admin.value.client.rpc("rim_admin_search_users_v2", {
      p_query: q,
      p_limit: limit
    });
    if (error) return Err(error);
    return Ok(data || []);
  }
  normalizeAdUrl(url) {
    let value = String(url ?? "").trim() || null;
    if (!value) return Ok(null);
    if (/^@[a-z0-9_]{3,24}$/i.test(value)) return Ok("rim:" + value);
    if (/^tg:@[a-z0-9_]{3,32}$/i.test(value)) return Ok(value);
    if (/^rim:@[a-z0-9_]{3,24}$/i.test(value)) return Ok(value);
    if (/^https?:\/\//i.test(value)) return Ok(value);
    return Err(new Error("\u0423\u043A\u0430\u0436\u0438\u0442\u0435 https://\u0441\u0441\u044B\u043B\u043A\u0443, @username \u043A\u0430\u043D\u0430\u043B\u0430 \u0420\u0418\u041C\u0430 \u0438\u043B\u0438 tg:@username \u043A\u0430\u043D\u0430\u043B\u0430 Telegram."));
  }
  async saveAd({
    title,
    body,
    url = null,
    channelId = null,
    imageFile = null,
    amount = 0,
    paymentStatus = "unpaid"
  } = {}) {
    const admin = this.#requireAdmin();
    if (!admin.ok) return admin;
    const adTitle = String(title ?? "").trim();
    const adBody = String(body ?? "").trim();
    if (!adTitle || !adBody) return Err(new Error("\u0417\u0430\u043F\u043E\u043B\u043D\u0438\u0442\u0435 \u0437\u0430\u0433\u043E\u043B\u043E\u0432\u043E\u043A \u0438 \u0442\u0435\u043A\u0441\u0442 \u043E\u0431\u044A\u044F\u0432\u043B\u0435\u043D\u0438\u044F."));
    const urlResult = this.normalizeAdUrl(url);
    if (!urlResult.ok) return urlResult;
    const destination = urlResult.value;
    const contractAmount = Number(amount);
    if (!Number.isFinite(contractAmount) || contractAmount < 0) {
      return Err(new Error("\u041D\u0435\u043A\u043E\u0440\u0440\u0435\u043A\u0442\u043D\u0430\u044F \u0441\u0443\u043C\u043C\u0430 \u0434\u043E\u0433\u043E\u0432\u043E\u0440\u0430."));
    }
    if (imageFile) {
      if (!["image/jpeg", "image/png", "image/webp", "image/gif"].includes(imageFile.type) || imageFile.size > 5 * 1024 * 1024) {
        return Err(new Error("\u0418\u0437\u043E\u0431\u0440\u0430\u0436\u0435\u043D\u0438\u0435 \u0434\u043E\u043B\u0436\u043D\u043E \u0431\u044B\u0442\u044C JPG, PNG, WEBP \u0438\u043B\u0438 GIF \u0434\u043E 5 \u041C\u0411."));
      }
    }
    return this.exclusive("admin-save-ad", async () => {
      let media = null;
      if (imageFile) {
        const ext = (imageFile.name?.split(".").pop() || "jpg").toLowerCase().replace(/[^a-z0-9]/g, "") || "jpg";
        const path = `${admin.value.user.id}/${crypto.randomUUID()}.${ext}`;
        const { error: up } = await admin.value.client.storage.from("rim-advertising").upload(path, imageFile, {
          contentType: imageFile.type,
          upsert: false
        });
        if (up) return Err(up);
        media = path;
      }
      const { data: campaign, error } = await admin.value.client.from("ad_campaigns").insert({
        title: adTitle,
        body: adBody,
        media_url: media,
        destination_url: destination,
        placement: "channel_feed",
        status: "active",
        created_by: admin.value.user.id
      }).select("id").single();
      if (error || !campaign || typeof campaign.id !== "string" || !campaign.id) {
        if (media) {
          try {
            await admin.value.client.storage.from("rim-advertising").remove([media]);
          } catch {
          }
        }
        return Err(error || new Error("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u0441\u043E\u0437\u0434\u0430\u0442\u044C \u0440\u0435\u043A\u043B\u0430\u043C\u043D\u0443\u044E \u043A\u0430\u043C\u043F\u0430\u043D\u0438\u044E."));
      }
      if (channelId) {
        const { error: te } = await admin.value.client.from("ad_campaign_targets").insert({
          campaign_id: campaign.id,
          target_type: "channel",
          channel_id: channelId
        });
        if (te) {
          await admin.value.client.from("ad_campaigns").delete().eq("id", campaign.id);
          if (media) {
            try {
              await admin.value.client.storage.from("rim-advertising").remove([media]);
            } catch {
            }
          }
          return Err(te);
        }
      }
      const { error: fe } = await admin.value.client.from("ad_campaign_financials").upsert({
        campaign_id: campaign.id,
        contract_amount: contractAmount,
        currency: "RUB",
        payment_status: paymentStatus || "unpaid",
        updated_at: (/* @__PURE__ */ new Date()).toISOString()
      });
      if (fe) {
        return Ok({ campaign, warning: "\u041A\u0430\u043C\u043F\u0430\u043D\u0438\u044F \u0441\u043E\u0437\u0434\u0430\u043D\u0430, \u043D\u043E \u0444\u0438\u043D\u0430\u043D\u0441\u043E\u0432\u0430\u044F \u0437\u0430\u043F\u0438\u0441\u044C \u043D\u0435 \u0441\u043E\u0445\u0440\u0430\u043D\u0435\u043D\u0430: " + (fe.message || fe) });
      }
      return Ok({ campaign });
    });
  }
  async listCampaigns({ limit = 100 } = {}) {
    const admin = this.#requireAdmin();
    if (!admin.ok) return admin;
    const { data, error } = await admin.value.client.from("ad_campaigns").select("id,title,body,media_url,destination_url,placement,status,created_at,starts_at,ends_at").order("created_at", { ascending: false }).limit(limit);
    if (error) return Err(error);
    return Ok(data || []);
  }
  async sendNotice({ username = "", title, body } = {}) {
    const admin = this.#requireAdmin();
    if (!admin.ok) return admin;
    const noticeTitle = String(title ?? "").trim();
    const noticeBody = String(body ?? "").trim();
    if (!noticeTitle || !noticeBody) {
      return Err(new Error("\u0417\u0430\u043F\u043E\u043B\u043D\u0438\u0442\u0435 \u0437\u0430\u0433\u043E\u043B\u043E\u0432\u043E\u043A \u0438 \u0442\u0435\u043A\u0441\u0442 \u043E\u0431\u0440\u0430\u0449\u0435\u043D\u0438\u044F."));
    }
    return this.exclusive("admin-send-notice", async () => {
      let userId = null;
      const raw = String(username ?? "").trim().replace(/^@/, "");
      if (raw) {
        const { data: data2, error: error2 } = await admin.value.client.from("profiles").select("id").eq("username", raw).maybeSingle();
        if (error2) return Err(error2);
        if (!data2) return Err(new Error("\u041F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u044C \u0441 \u0442\u0430\u043A\u0438\u043C username \u043D\u0435 \u043D\u0430\u0439\u0434\u0435\u043D."));
        const resolvedUserId = data2.id;
        if (typeof resolvedUserId !== "string" || !resolvedUserId) {
          return Err(new Error("\u041D\u0435\u043A\u043E\u0440\u0440\u0435\u043A\u0442\u043D\u044B\u0439 \u0438\u0434\u0435\u043D\u0442\u0438\u0444\u0438\u043A\u0430\u0442\u043E\u0440 \u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u044F."));
        }
        userId = resolvedUserId;
      }
      const { data, error } = await admin.value.client.rpc("rim_admin_send_notice", {
        p_user_id: userId,
        p_title: noticeTitle,
        p_body: noticeBody
      });
      if (error) return Err(error);
      return Ok(data);
    });
  }
  async createNotificationCampaign({
    title,
    body,
    imageFile = null,
    imageUrl = null,
    design = "winter",
    deliveryMode = "popup",
    startsAt = (/* @__PURE__ */ new Date()).toISOString(),
    repeatIntervalMinutes = 0,
    maxDeliveries = 1,
    active = true
  } = {}) {
    const admin = this.#requireAdmin();
    if (!admin.ok) return admin;
    const cleanTitle = String(title ?? "").trim();
    const cleanBody = String(body ?? "").trim();
    if (!cleanTitle || cleanTitle.length > 120 || !cleanBody || cleanBody.length > 4e3) {
      return Err(new Error("\u0417\u0430\u0433\u043E\u043B\u043E\u0432\u043E\u043A: \u0434\u043E 120 \u0441\u0438\u043C\u0432\u043E\u043B\u043E\u0432; \u0442\u0435\u043A\u0441\u0442: \u043E\u0442 1 \u0434\u043E 4000 \u0441\u0438\u043C\u0432\u043E\u043B\u043E\u0432."));
    }
    if (!["winter", "aurora", "imperial", "minimal"].includes(design)) return Err(new Error("\u041D\u0435\u0438\u0437\u0432\u0435\u0441\u0442\u043D\u044B\u0439 \u0434\u0438\u0437\u0430\u0439\u043D \u0443\u0432\u0435\u0434\u043E\u043C\u043B\u0435\u043D\u0438\u044F."));
    if (!["message", "popup", "both"].includes(deliveryMode)) return Err(new Error("\u041D\u0435\u0438\u0437\u0432\u0435\u0441\u0442\u043D\u044B\u0439 \u0441\u043F\u043E\u0441\u043E\u0431 \u0434\u043E\u0441\u0442\u0430\u0432\u043A\u0438."));
    const repeat = Number(repeatIntervalMinutes);
    const count = Number(maxDeliveries);
    const start = new Date(startsAt);
    if (!Number.isInteger(repeat) || repeat < 0 || repeat > 525600) return Err(new Error("\u0418\u043D\u0442\u0435\u0440\u0432\u0430\u043B \u043F\u043E\u0432\u0442\u043E\u0440\u0430 \u0434\u043E\u043B\u0436\u0435\u043D \u0431\u044B\u0442\u044C \u043E\u0442 0 \u0434\u043E 525600 \u043C\u0438\u043D\u0443\u0442."));
    if (!Number.isInteger(count) || count < 1 || count > 100) return Err(new Error("\u041A\u043E\u043B\u0438\u0447\u0435\u0441\u0442\u0432\u043E \u043F\u043E\u043A\u0430\u0437\u043E\u0432 \u0434\u043E\u043B\u0436\u043D\u043E \u0431\u044B\u0442\u044C \u043E\u0442 1 \u0434\u043E 100."));
    if (Number.isNaN(start.getTime())) return Err(new Error("\u041D\u0435\u043A\u043E\u0440\u0440\u0435\u043A\u0442\u043D\u0430\u044F \u0434\u0430\u0442\u0430 \u043D\u0430\u0447\u0430\u043B\u0430."));
    let mediaUrl = String(imageUrl ?? "").trim() || null;
    if (mediaUrl && !/^https:\/\//i.test(mediaUrl)) return Err(new Error("\u0421\u0441\u044B\u043B\u043A\u0430 \u043D\u0430 \u0438\u0437\u043E\u0431\u0440\u0430\u0436\u0435\u043D\u0438\u0435 \u0434\u043E\u043B\u0436\u043D\u0430 \u043D\u0430\u0447\u0438\u043D\u0430\u0442\u044C\u0441\u044F \u0441 https://."));
    if (imageFile) {
      if (!["image/jpeg", "image/png", "image/webp", "image/gif"].includes(imageFile.type) || imageFile.size > 5 * 1024 * 1024) {
        return Err(new Error("\u0418\u0437\u043E\u0431\u0440\u0430\u0436\u0435\u043D\u0438\u0435 \u0434\u043E\u043B\u0436\u043D\u043E \u0431\u044B\u0442\u044C JPG, PNG, WEBP \u0438\u043B\u0438 GIF \u0434\u043E 5 \u041C\u0411."));
      }
    }
    return this.exclusive("admin-notification-create", async () => {
      let uploadedPath = null;
      if (imageFile) {
        const ext = (imageFile.name?.split(".").pop() || "jpg").toLowerCase().replace(/[^a-z0-9]/g, "") || "jpg";
        const path = `${admin.value.user.id}/notifications/${crypto.randomUUID()}.${ext}`;
        const { error: uploadError } = await admin.value.client.storage.from("rim-advertising").upload(path, imageFile, {
          contentType: imageFile.type,
          upsert: false
        });
        if (uploadError) return Err(uploadError);
        uploadedPath = path;
        const { data: data2 } = admin.value.client.storage.from("rim-advertising").getPublicUrl(path);
        mediaUrl = data2?.publicUrl || null;
        if (!mediaUrl) {
          try {
            await admin.value.client.storage.from("rim-advertising").remove([path]);
          } catch {
          }
          return Err(new Error("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u043F\u043E\u043B\u0443\u0447\u0438\u0442\u044C \u0441\u0441\u044B\u043B\u043A\u0443 \u043D\u0430 \u0438\u0437\u043E\u0431\u0440\u0430\u0436\u0435\u043D\u0438\u0435."));
        }
      }
      const { data, error } = await admin.value.client.from("rim_admin_notification_campaigns").insert({
        title: cleanTitle,
        body: cleanBody,
        image_url: mediaUrl,
        design,
        delivery_mode: deliveryMode,
        starts_at: start.toISOString(),
        repeat_interval_minutes: repeat,
        max_deliveries: count,
        is_active: active === true,
        created_by: admin.value.user.id
      }).select("id,title,body,image_url,design,delivery_mode,starts_at,repeat_interval_minutes,max_deliveries,is_active,created_at").single();
      if (error || !data) {
        if (uploadedPath) {
          try {
            await admin.value.client.storage.from("rim-advertising").remove([uploadedPath]);
          } catch {
          }
        }
        return Err(error || new Error("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u0441\u043E\u0437\u0434\u0430\u0442\u044C \u043A\u0430\u043C\u043F\u0430\u043D\u0438\u044E \u0443\u0432\u0435\u0434\u043E\u043C\u043B\u0435\u043D\u0438\u0439."));
      }
      return Ok(data);
    });
  }
  async listNotificationCampaigns({ limit = 100 } = {}) {
    const admin = this.#requireAdmin();
    if (!admin.ok) return admin;
    const { data, error } = await admin.value.client.from("rim_admin_notification_campaigns").select("id,title,body,image_url,design,delivery_mode,starts_at,repeat_interval_minutes,max_deliveries,is_active,created_at").order("created_at", { ascending: false }).limit(limit);
    if (error) return Err(error);
    return Ok(data || []);
  }
  async setNotificationCampaignActive(id, active) {
    const admin = this.#requireAdmin();
    if (!admin.ok) return admin;
    if (!id) return Err(new Error("\u041D\u0435 \u0443\u043A\u0430\u0437\u0430\u043D\u0430 \u043A\u0430\u043C\u043F\u0430\u043D\u0438\u044F."));
    return this.exclusive(`admin-notification-status:${id}`, async () => {
      const { data, error } = await admin.value.client.from("rim_admin_notification_campaigns").update({ is_active: active === true, updated_at: (/* @__PURE__ */ new Date()).toISOString() }).eq("id", id).select("id,is_active").maybeSingle();
      if (error) return Err(error);
      if (!data) return Err(new Error("\u041A\u0430\u043C\u043F\u0430\u043D\u0438\u044F \u043D\u0435 \u043D\u0430\u0439\u0434\u0435\u043D\u0430 \u0438\u043B\u0438 \u0434\u043E\u0441\u0442\u0443\u043F \u0437\u0430\u043F\u0440\u0435\u0449\u0451\u043D."));
      return Ok(data);
    });
  }
  async dashboardStats({ days = 14 } = {}) {
    const admin = this.#requireAdmin();
    if (!admin.ok) return admin;
    const [stats, series] = await Promise.all([
      admin.value.client.rpc("rim_admin_dashboard_stats_v2"),
      admin.value.client.rpc("rim_admin_analytics_timeseries", { p_days: days })
    ]);
    if (stats.error) return Err(stats.error);
    return Ok({
      stats: stats.data || {},
      series: series.error ? [] : series.data || [],
      seriesError: series.error || null
    });
  }
  async findAdChannels(query, { limit = 30 } = {}) {
    const admin = this.#requireAdmin();
    if (!admin.ok) return admin;
    const raw = String(query ?? "").trim();
    if (raw.length < 2) return Err(new Error("\u0412\u0432\u0435\u0434\u0438\u0442\u0435 \u043C\u0438\u043D\u0438\u043C\u0443\u043C \u0434\u0432\u0430 \u0441\u0438\u043C\u0432\u043E\u043B\u0430."));
    const term = raw.replace(/[,%()]/g, " ").trim();
    if (term.length < 2) return Err(new Error("\u0412\u0432\u0435\u0434\u0438\u0442\u0435 \u043C\u0438\u043D\u0438\u043C\u0443\u043C \u0434\u0432\u0430 \u0441\u0438\u043C\u0432\u043E\u043B\u0430."));
    const { data, error } = await admin.value.client.from("channels").select("id,title,username").or(`title.ilike.%${term}%,username.ilike.%${term}%`).order("title").limit(limit);
    if (error) return Err(error);
    return Ok(data || []);
  }
  async listSessions(userId) {
    const admin = this.#requireAdmin();
    if (!admin.ok) return admin;
    if (!userId) return Err(new Error("\u041D\u0435 \u0443\u043A\u0430\u0437\u0430\u043D \u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u044C."));
    const { data, error } = await admin.value.client.rpc("rim_admin_list_sessions", {
      p_user_id: userId
    });
    if (error) return Err(error);
    return Ok(data || []);
  }
  async revokeSession(sessionId, { skipConfirm = false } = {}) {
    const admin = this.#requireAdmin();
    if (!admin.ok) return admin;
    if (!sessionId) return Err(new Error("\u041D\u0435 \u0443\u043A\u0430\u0437\u0430\u043D \u0441\u0435\u0430\u043D\u0441."));
    if (!skipConfirm && !this.confirm("\u0417\u0430\u0432\u0435\u0440\u0448\u0438\u0442\u044C \u0441\u0435\u0430\u043D\u0441?")) return Ok({ cancelled: true });
    const { error } = await admin.value.client.rpc("rim_admin_revoke_session", {
      p_session_id: sessionId
    });
    if (error) return Err(error);
    return Ok(true);
  }
}
export {
  AdminCommandService
};
