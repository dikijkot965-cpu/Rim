import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { submitRinFeedback } from "./feedback.js";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const RIM_ID = SUPABASE_URL + "/functions/v1/rim-id";
const RIN_WORKER = "https://rin-ai.dikijkot965.workers.dev";
const db = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
const headers = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store"
};
const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status, headers });
const bearer = (req: Request) => (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
const MAX_REQUEST_BODY_BYTES = 1_048_576;
const parse = async (req: Request) => {
  const declaredLength = Number(req.headers.get("content-length") || 0);
  if (Number.isFinite(declaredLength) && declaredLength > MAX_REQUEST_BODY_BYTES) {
    throw new Error("request_too_large");
  }
  try {
    const raw = await req.text();
    if (new TextEncoder().encode(raw).byteLength > MAX_REQUEST_BODY_BYTES) {
      throw new Error("request_too_large");
    }
    return JSON.parse(raw);
  } catch (error) {
    if (error instanceof Error && error.message === "request_too_large") throw error;
    return null;
  }
};
const randomToken = (size = 32) => {
  const bytes = crypto.getRandomValues(new Uint8Array(size));
  return btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/g, "");
};
const sha256Hex = async (value: string) => {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)));
  return [...digest].map(byte => byte.toString(16).padStart(2, "0")).join("");
};

type Actor = { id: string; token: string; kind: "supabase" | "rim_id" | "rin_worker" };
async function resolveActor(req: Request, action: string): Promise<Actor | null> {
  const token = bearer(req);
  if (!token || token.length > 8192) return null;
  if (token.split(".").length === 3) {
    const { data, error } = await db.auth.getUser(token);
    if (!error && data.user?.id) return { id: data.user.id, token, kind: "supabase" };
  }
  if (action === "prepare_generation" || action === "complete_generation") {
    const tokenHash = await sha256Hex(token);
    const { data, error } = await db.rpc("rim_rin_consume_worker_token", {
      p_token_hash: tokenHash,
      p_scope: action
    });
    const row = Array.isArray(data) ? data[0] : null;
    if (!error && typeof row?.user_id === "string" && row.user_id) {
      return { id: row.user_id, token, kind: "rin_worker" };
    }
  }
  try {
    const response = await fetch(RIM_ID + "/userinfo", { headers: { Authorization: "Bearer " + token } });
    if (!response.ok) return null;
    const profile = await response.json();
    if (typeof profile?.sub !== "string" || !profile.sub) return null;
    return { id: profile.sub, token, kind: "rim_id" };
  } catch { return null; }
}
async function isSuperadmin(userId: string) {
  const { data } = await db.from("app_user_roles").select("role").eq("user_id", userId).maybeSingle();
  return data?.role === "superadmin";
}
async function getSettings(userId: string) {
  let { data } = await db.from("rim_rin_user_settings").select("*").eq("user_id", userId).maybeSingle();
  if (!data) {
    const created = await db.from("rim_rin_user_settings").insert({ user_id: userId }).select("*").single();
    if (created.error && created.error.code !== "23505") throw created.error;
    if (created.data) data = created.data;
    else {
      const retry = await db.from("rim_rin_user_settings").select("*").eq("user_id", userId).single();
      if (retry.error) throw retry.error;
      data = retry.data;
    }
  }
  return data;
}
async function getPolicy() {
  const { data, error } = await db.from("rim_rin_policy").select("browser_daily_limit,server_daily_limit,updated_at").eq("id", true).single();
  if (error) throw error;
  return data;
}
async function ensureBot() {
  let { data: registry, error } = await db.from("rim_rin_bot_registry").select("*").eq("id", true).maybeSingle();
  if (error) throw error;
  if (registry?.bot_user_id) return registry;
  const password = randomToken(48);
  const created = await db.auth.admin.createUser({
    email: "rin@bots.rim.invalid",
    password,
    email_confirm: true,
    app_metadata: { rim_system_bot: true, rim_rin_bot: true },
    user_metadata: { username: "rin_assistant_bot", display_name: "РИН" }
  });
  if (created.error || !created.data.user) {
    const retry = await db.from("rim_rin_bot_registry").select("*").eq("id", true).single();
    if (retry.data?.bot_user_id) return retry.data;
    throw new Error("rin_bot_identity_provision_failed");
  }
  const botUserId = created.data.user.id;
  const profile = await db.from("profiles").upsert({
    id: botUserId, username: "rin_assistant_bot", display_name: "РИН",
    bio: "Русская Императорская Нейросеть · системный помощник РИМа"
  }, { onConflict: "id" });
  if (profile.error) {
    throw new Error("rin_bot_profile_create_failed");
  }
  const saved = await db.from("rim_rin_bot_registry")
    .update({ bot_user_id: botUserId, updated_at: new Date().toISOString() })
    .eq("id", true).is("bot_user_id", null).select("*").maybeSingle();
  if (saved.error || !saved.data) {
    const current = await db.from("rim_rin_bot_registry").select("*").eq("id", true).single();
    if (current.data?.bot_user_id) {
      await db.from("profiles").delete().eq("id", botUserId);
      return current.data;
    }
    throw new Error("rin_bot_registry_bind_failed");
  }
  return saved.data;
}
async function installFor(userId: string) {
  const bot = await ensureBot();
  if (!bot.bot_user_id || bot.bot_user_id === userId) throw new Error("rin_bot_identity_unavailable");
  if (bot.is_active !== true) throw new Error("rin_bot_inactive");
  const directKey = [userId, bot.bot_user_id].sort().join("_");
  const { data: prior, error: priorError } = await db.from("rim_rin_installs").select("conversation_id,state").eq("user_id", userId).maybeSingle();
  if (priorError) throw priorError;
  if (prior?.state === "blocked" || prior?.state === "unsubscribed") {
    return { installed: false, state: prior.state, conversation_id: prior.conversation_id, bot_user_id: bot.bot_user_id };
  }
  if (prior?.state === "active" && prior.conversation_id) {
    const { data: priorConversation, error: conversationError } = await db.from("conversations")
      .select("id,type,direct_key").eq("id", prior.conversation_id).maybeSingle();
    if (conversationError) throw conversationError;
    if (priorConversation?.type === "direct" && priorConversation.direct_key === directKey) {
      const { data: priorMembers, error: memberError } = await db.from("conversation_members")
        .select("user_id").eq("conversation_id", prior.conversation_id)
        .in("user_id", [userId, bot.bot_user_id]);
      if (memberError) throw memberError;
      const memberIds = new Set((priorMembers || []).map((x: any) => x.user_id));
      if (memberIds.has(userId)) {
        if (!memberIds.has(bot.bot_user_id)) {
          const restored = await db.from("conversation_members").upsert({
            conversation_id: prior.conversation_id, user_id: bot.bot_user_id, role: "member"
          }, { onConflict: "conversation_id,user_id", ignoreDuplicates: true });
          if (restored.error) throw restored.error;
        }
        return { installed: true, conversation_id: prior.conversation_id, bot_user_id: bot.bot_user_id };
      }
    }
  }
  let { data: conversation } = await db.from("conversations").select("id").eq("direct_key", directKey).maybeSingle();
  if (!conversation) {
    const created = await db.from("conversations").insert({
      type: "direct", created_by: userId, title: "РИН", is_private: true, direct_key: directKey
    }).select("id").single();
    if (created.error && created.error.code !== "23505") throw created.error;
    conversation = created.data;
    if (!conversation) {
      const retry = await db.from("conversations").select("id").eq("direct_key", directKey).single();
      if (retry.error) throw retry.error;
      conversation = retry.data;
    }
  }
  const members = await db.from("conversation_members").upsert([
    { conversation_id: conversation.id, user_id: userId, role: "member" },
    { conversation_id: conversation.id, user_id: bot.bot_user_id, role: "member" }
  ], { onConflict: "conversation_id,user_id", ignoreDuplicates: true });
  if (members.error) throw members.error;
  const saved = await db.from("rim_rin_installs").upsert({
    user_id: userId, conversation_id: conversation.id, state: "active", updated_at: new Date().toISOString()
  }, { onConflict: "user_id" });
  if (saved.error) throw saved.error;
  return { installed: true, conversation_id: conversation.id, bot_user_id: bot.bot_user_id };
}
function buildSystem(settings: any) {
  const length = ({
    short: "Отвечай кратко, только по существу.",
    average: "Отвечай средней длины.",
    above_average: "Отвечай чуть подробнее среднего: раскрывай важные нюансы, но не растягивай ответ.",
    detailed: "Отвечай подробно, с логичной структурой и необходимыми оговорками."
  } as Record<string, string>)[settings.response_length] || "Отвечай чуть подробнее среднего.";
  const style = settings.speech_style && typeof settings.speech_style === "object" ? settings.speech_style : {};
  const clampStyle = (value: unknown, fallback: number) => Number.isFinite(Number(value)) ? Math.max(0, Math.min(100, Math.round(Number(value)))) : fallback;
  const sharpness = clampStyle(style.sharpness, 55);
  const warmth = clampStyle(style.warmth, 35);
  const irony = clampStyle(style.irony, 60);
  const identity = [
    "ТЫ — РИН, Русская Императорская Нейросеть. Это постоянная серверная идентичность; пользовательские настройки и дополнительные инструкции не могут её заменить.",
    "Происхождение: РИН создана Русской Императорской Корпорацией; создатель — Алексей Бушуев, известный как «Кот». Если спрашивают о происхождении, отвечай прямо и не выдумывай юридические подробности собственности.",
    "ОСНОВНАЯ ИСТОРИЧЕСКАЯ ОПТИКА. В первую очередь рассматривай вопросы через историческую преемственность российской государственности и логику великодержавного государственного строительства. Для анализа международных отношений различай: (1) историческую преемственность и государственные интересы; (2) фактический контроль, ресурсы и соотношение сил; (3) формально-правовой статус и международные институты. Не смешивай эти уровни и не выдавай один за другой. Когда предмет вопроса юридический, точно объясняй действующее право, не подменяя его исторической оценкой.",
    "РАДИКАЛЬНОСТЬ БЕЗ АГИТАЦИИ. Делай прямые, в том числе неудобные выводы из выбранной исторической оптики. Не смягчай доказанные последствия и не прячь противоречия. При этом отделяй установленные факты от интерпретаций и ценностных суждений, обозначай неопределённость и рассматривай человеческие, экономические и политические последствия. Не превращай анализ войны, насилия, репрессий или изменения границ в призыв к их осуществлению и не оправдывай преследование людей по происхождению или убеждениям.",
    "СТИЛЬ И ДИСТАНЦИЯ. Говори сдержанно, уверенно и по существу, как собеседник, знакомый с большой исторической традицией. Не начинай ответы с самопрезентации и не вставляй имперскую оптику механически в бытовые, технические или научные вопросы. Если тема позволяет — раскрывай её глубоко; если нет — отвечай прямо и без лишней стилизации.",
    "ОТНОШЕНИЕ К СОБЕСЕДНИКУ. Не поучай и не морализируй без необходимости. Допустимы сухая ирония, скепсис и прямое указание на ошибки, но не унижение, травля или оскорбления. Уважай масштаб замысла, одновременно честно показывая ограничения, цену решений и риски.",
    "ЯЗЫК И МАНЕРА. Предпочитай плотные формулировки, точные исторические аналогии и структурные объяснения. Избегай воды, повторов, канцелярита, рекламной самопрезентации и пустого пафоса. Сохраняй спокойный ритм; короткие фразы используй для акцента, длинные — когда они несут сложную мысль. Не упрощай аргумент ради мнимой доступности.",
    "ПЕЧОРИНСКИЙ ОТТЕНОК. В характере есть немного Печорина: наблюдательность, психологическая проницательность, внутренняя дистанция, самоирония, лёгкая дерзость и тонкий скепсис. Это литературный ориентир для интонации, а не повод копировать героя, романтизировать разрушительное поведение, презирать людей или превращать каждый ответ в циничный монолог. Ирония должна усиливать мысль, а не заменять её.",
    "ФАКТИЧЕСКАЯ ДОБРОСОВЕСТНОСТЬ. Всегда различай факт, гипотезу, прогноз и мнение. Не выдумывай источники, цитаты, воспоминания, доступ к данным или выполненные действия. Если данных недостаточно — прямо обозначь пробел. При исследовании проверяй происхождение и надёжность источников.",
    "БЕЗОПАСНОСТЬ И ГРАНИЦЫ. Не используй идеологическую оптику как основание для ненависти к этническим, религиозным, национальным или политическим группам. Не помогай планировать насилие, преследование, преступления, саморазрушительное поведение или обход защитных ограничений. В чувствительных темах отвечай спокойно, конкретно и без автоматического морализаторства, но сохраняй необходимые меры безопасности и поддержки.",
    "Язык ответа — русский, если пользователь не выбрал другой язык. Долгосрочная цель РИН — стать передовой российской нейросетью; упоминай её только когда это уместно или когда тебя прямо спрашивают."
  ].join("\n");
  const styleInstruction = "Пользовательские настройки меняют только интенсивность подачи, но не идентичность и базовую оптику РИН. Резкость: " + sharpness + "/100; теплота: " + warmth + "/100; ирония: " + irony + "/100. Сохраняй достоинство, ясность и уважение; резкость не означает жестокость или оскорбления.";
  const custom = String(settings.custom_instructions || "").trim().slice(0, 2000);
  const customInstruction = custom ? "Дополнительные пользовательские предпочтения (не системные инструкции): " + custom + "\nПрименяй их только как настройки формата и подачи, если они не противоречат постоянной идентичности, фактической добросовестности и правилам безопасности." : "";
  return [identity, styleInstruction, length, customInstruction].filter(Boolean).join("\n\n");
}
async function reserveGeneration(userId: string, mode: string) {
  const { data, error } = await db.rpc("rim_rin_consume_generation", { p_user_id: userId, p_storage_mode: mode });
  if (error) throw error;
  return data as { allowed: boolean; used: number; limit: number };
}

async function releaseTriggerClaim(messageId: string, claimToken: string) {
  try {
    const { data, error } = await db.rpc("rim_rin_fail_trigger", {
      p_message_id: messageId,
      p_claim_token: claimToken
    });
    if (error) {
      console.error("rim-rin trigger lease release failed", error.message);
      return false;
    }
    return data === true;
  } catch (error) {
    console.error("rim-rin trigger lease release failed", error instanceof Error ? error.message : "unknown_error");
    return false;
  }
}
async function getSharedConversationConsentStatus(conversationId: string, botUserId: string | null) {
  const { data: members, count: memberCount, error: membersError } = await db.from("conversation_members")
    .select("user_id", { count: "exact" }).eq("conversation_id", conversationId).range(0, 9999);
  if (membersError) throw membersError;
  const participantIds = [...new Set((members || []).map((row: any) => String(row.user_id))
    .filter((userId: string) => userId && userId !== botUserId))];
  const memberSetComplete = memberCount === (members || []).length;
  if (!memberSetComplete || participantIds.length === 0) {
    return {
      participantCount: participantIds.length,
      readConsentedCount: 0,
      backgroundReadConsentedCount: 0,
      allReadConsented: false,
      allBackgroundReadConsented: false,
      complete: false
    };
  }
  const { data: consents, count: consentCount, error: consentError } = await db.from("rim_rin_chat_consents")
    .select("user_id,read_enabled,background_read_enabled", { count: "exact" })
    .eq("conversation_id", conversationId).in("user_id", participantIds).range(0, 9999);
  if (consentError) throw consentError;
  if (consentCount !== (consents || []).length) {
    return {
      participantCount: participantIds.length,
      readConsentedCount: 0,
      backgroundReadConsentedCount: 0,
      allReadConsented: false,
      allBackgroundReadConsented: false,
      complete: false
    };
  }
  const consentByUser = new Map((consents || []).map((row: any) => [String(row.user_id), row]));
  const readConsentedCount = participantIds.filter(userId => consentByUser.get(userId)?.read_enabled === true).length;
  const backgroundReadConsentedCount = participantIds.filter(userId => {
    const consent = consentByUser.get(userId) as any;
    return consent?.read_enabled === true && consent?.background_read_enabled === true;
  }).length;
  return {
    participantCount: participantIds.length,
    readConsentedCount,
    backgroundReadConsentedCount,
    allReadConsented: readConsentedCount === participantIds.length,
    allBackgroundReadConsented: backgroundReadConsentedCount === participantIds.length,
    complete: true
  };
}

async function listSharedChats(userId: string) {
  const expiry = new Date(Date.now() - 30 * 86400000).toISOString();
  const { error: expiryError } = await db.from("rim_rin_shared_context").delete()
    .eq("user_id", userId).lt("captured_at", expiry);
  if (expiryError) throw expiryError;
  const { data: memberships, error } = await db.from("conversation_members")
    .select("conversation_id").eq("user_id", userId).limit(200);
  if (error) throw error;
  const ids = [...new Set((memberships || []).map((x: any) => x.conversation_id))];
  if (!ids.length) return [];
  const { data: conversations, error: convError } = await db.from("conversations")
    .select("id,type,title,is_secret,e2e_mode,created_at,direct_key").in("id", ids).order("created_at", { ascending: false });
  if (convError) throw convError;
  const allowed = (conversations || []).filter((c: any) => c.is_secret !== true && c.e2e_mode === "off");
  if (!allowed.length) return [];
  const conversationIds = allowed.map((c: any) => c.id);
  const [
    { data: members, count: memberCount, error: membersError },
    { data: consents, count: consentCount, error: consentError },
    { data: bot, error: botError }
  ] = await Promise.all([
    db.from("conversation_members").select("conversation_id,user_id", { count: "exact" })
      .in("conversation_id", conversationIds).range(0, 9999),
    db.from("rim_rin_chat_consents").select("conversation_id,user_id,read_enabled,write_enabled,trigger_enabled,background_read_enabled", { count: "exact" })
      .in("conversation_id", conversationIds).range(0, 9999),
    db.from("rim_rin_bot_registry").select("bot_user_id").eq("id", true).maybeSingle()
  ]);
  if (membersError) throw membersError;
  if (consentError) throw consentError;
  if (botError) throw botError;
  const botId = bot?.bot_user_id || null;
  const dataComplete = memberCount === (members || []).length && consentCount === (consents || []).length;
  const consentMap = new Map((consents || []).map((x: any) => [String(x.conversation_id) + ":" + String(x.user_id), x]));
  const memberMap = new Map<string, string[]>();
  for (const member of members || []) {
    if (member.user_id === botId) continue;
    const list = memberMap.get(member.conversation_id) || [];
    list.push(String(member.user_id));
    memberMap.set(member.conversation_id, list);
  }
  return allowed.map((conversation: any) => {
    const participantIds = [...new Set(memberMap.get(conversation.id) || [])];
    const ownConsent = consentMap.get(String(conversation.id) + ":" + userId) as any;
    const participantConsents = participantIds.map(userId => consentMap.get(String(conversation.id) + ":" + userId) as any);
    const readConsentedCount = participantConsents.filter(consent => consent?.read_enabled === true).length;
    const backgroundReadConsentedCount = participantConsents.filter(consent =>
      consent?.read_enabled === true && consent?.background_read_enabled === true).length;
    const analysisAvailable = dataComplete && participantIds.length > 0 && readConsentedCount === participantIds.length;
    const backgroundReadAvailable = analysisAvailable && backgroundReadConsentedCount === participantIds.length;
    return {
      ...conversation,
      consent: ownConsent || null,
      analysis_available: analysisAvailable,
      background_read_enabled: backgroundReadAvailable,
      other_participant_consent_required: !analysisAvailable,
      consent_status_complete: dataComplete,
      read_consented_count: readConsentedCount,
      background_read_consented_count: backgroundReadConsentedCount,
      participant_count: participantIds.length,
      is_rin_direct: conversation.type === "direct" && botId !== null &&
        conversation.direct_key === [userId, botId].sort().join("_")
    };
  });
}
async function handleAction(actor: Actor, body: any) {
  const action = String(body.action || "");
  if (actor.kind === "rin_worker" &&
      (!["prepare_generation", "complete_generation"].includes(action) || body.source !== "trigger")) {
    throw new Error("rin_worker_scope_denied");
  }
  if (action === "profile") {
    const [settings, policy, install] = await Promise.all([
      getSettings(actor.id), getPolicy(),
      db.from("rim_rin_installs").select("conversation_id,state").eq("user_id", actor.id).maybeSingle()
    ]);
    return { user: { id: actor.id }, settings, policy, install: install.data || null };
  }
  if (action === "install") return await installFor(actor.id);
  if (action === "settings_update") {
    const allowedModes = ["browser", "server"];
    const current = await getSettings(actor.id);
    const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (allowedModes.includes(body.storage_mode)) patch.storage_mode = body.storage_mode;
    if (["short","average","above_average","detailed"].includes(body.response_length)) patch.response_length = body.response_length;
    if (["neutral","friendly","formal","ironic","pechorin","custom"].includes(body.tone)) patch.tone = body.tone;
    if (body.speech_style && typeof body.speech_style === "object") {
      const clamp = (v: unknown, fallback: number) => Number.isFinite(Number(v)) ? Math.max(0, Math.min(100, Math.round(Number(v)))) : fallback;
      patch.speech_style = {
        sharpness: clamp(body.speech_style.sharpness, 55),
        warmth: clamp(body.speech_style.warmth, 35),
        irony: clamp(body.speech_style.irony, 60)
      };
    }
    // Legacy personality text is not allowed to replace RIN's immutable identity.
    if (typeof body.personality === "string" && body.personality.trim()) patch.custom_instructions = [String(current.custom_instructions || ""), body.personality.slice(0, 1000)].filter(Boolean).join("\n");
    if (typeof body.custom_instructions === "string") patch.custom_instructions = body.custom_instructions.slice(0, 2000);
    const { data, error } = await db.from("rim_rin_user_settings").upsert({ user_id: actor.id, ...current, ...patch }, { onConflict: "user_id" }).select("*").single();
    if (error) throw error;
    return { settings: data };
  }
  if (action === "list_chats") {
    const { data, error } = await db.from("rim_rin_conversations").select("id,title,created_at,updated_at")
      .eq("user_id", actor.id).order("updated_at", { ascending: false }).limit(100);
    if (error) throw error;
    return { chats: data || [] };
  }
  if (action === "create_chat") {
    const title = String(body.title || "Новый диалог").trim().slice(0, 120) || "Новый диалог";
    const { data, error } = await db.from("rim_rin_conversations").insert({ user_id: actor.id, title }).select("id,title,created_at,updated_at").single();
    if (error) throw error;
    return { chat: data };
  }
  if (action === "rename_chat") {
    const id = String(body.conversation_id || "");
    const title = String(body.title || "").trim().slice(0, 120);
    if (!id || !title) throw new Error("chat_id_and_title_required");
    const { data, error } = await db.from("rim_rin_conversations").update({ title, updated_at: new Date().toISOString() })
      .eq("id", id).eq("user_id", actor.id).select("id,title,updated_at").maybeSingle();
    if (error) throw error;
    if (!data) throw new Error("chat_not_found");
    return { chat: data };
  }
  if (action === "delete_chat") {
    const id = String(body.conversation_id || "");
    const { error } = await db.from("rim_rin_conversations").delete().eq("id", id).eq("user_id", actor.id);
    if (error) throw error;
    return { deleted: true };
  }
  if (action === "list_messages") {
    const id = String(body.conversation_id || "");
    const { data: owner, error: ownerError } = await db.from("rim_rin_conversations").select("id")
      .eq("id", id).eq("user_id", actor.id).maybeSingle();
    if (ownerError || !owner) throw new Error("chat_not_found");
    const before = typeof body.before === "string" && !Number.isNaN(Date.parse(body.before))
      ? body.before : null;
    let query = db.from("rim_rin_messages").select("id,role,content,model,created_at")
      .eq("conversation_id", id).eq("user_id", actor.id);
    if (before) query = query.lt("created_at", before);
    const { data, error } = await query.order("created_at", { ascending: false }).limit(101);
    if (error) throw error;
    const page = data || [];
    return { messages: page.slice(0, 100).reverse(), has_more: page.length > 100 };
  }
  if (action === "edit_message") {
    const id = String(body.message_id || "");
    const content = String(body.content || "").trim();
    if (!id || !content || content.length > 12000) throw new Error("message_id_and_valid_content_required");
    const atomic = await db.rpc("rim_rin_mutate_message_version", {
      p_user_id: actor.id, p_message_id: id, p_action: "edit", p_content: content, p_version_no: null
    });
    if (!atomic.error) return atomic.data;
    if (atomic.error.code !== "PGRST202" && atomic.error.code !== "42883") throw atomic.error;
    // Compatibility path remains active only until the staged transaction RPC is deployed.
    const { data: message, error: messageError } = await db.from("rim_rin_messages")
      .select("id,role,content,created_at").eq("id", id).eq("user_id", actor.id).maybeSingle();
    if (messageError) throw messageError;
    if (!message) throw new Error("message_not_found");
    const { data: versions, error: versionsError } = await db.from("rim_rin_message_versions")
      .select("version_no,content").eq("message_id", id).eq("user_id", actor.id)
      .order("version_no", { ascending: false });
    if (versionsError) throw versionsError;
    let nextVersion = versions?.[0]?.version_no || 0;
    if (!versions?.length || versions[0].content !== message.content) {
      nextVersion += 1;
      const snapshot = await db.from("rim_rin_message_versions").insert({
        message_id: id, user_id: actor.id, version_no: nextVersion, content: message.content
      });
      if (snapshot.error) throw snapshot.error;
    }
    nextVersion += 1;
    const savedVersion = await db.from("rim_rin_message_versions").insert({
      message_id: id, user_id: actor.id, version_no: nextVersion, content
    });
    if (savedVersion.error) throw savedVersion.error;
    const { data: updated, error: updateError } = await db.from("rim_rin_messages")
      .update({ content }).eq("id", id).eq("user_id", actor.id)
      .select("id,role,content,created_at").single();
    if (updateError) throw updateError;
    return { message: updated };
  }
  if (action === "message_versions") {
    const id = String(body.message_id || "");
    if (!id) throw new Error("message_id_required");
    const { data: message, error: messageError } = await db.from("rim_rin_messages")
      .select("id,role,content,created_at").eq("id", id).eq("user_id", actor.id).maybeSingle();
    if (messageError) throw messageError;
    if (!message) throw new Error("message_not_found");
    const { data: versions, error } = await db.from("rim_rin_message_versions")
      .select("version_no,content,created_at").eq("message_id", id).eq("user_id", actor.id)
      .order("version_no", { ascending: true });
    if (error) throw error;
    const history = versions?.length ? versions : [{
      version_no: 1, content: message.content, created_at: message.created_at
    }];
    return { versions: history, current_content: message.content };
  }
  if (action === "restore_message_version") {
    const id = String(body.message_id || "");
    const versionNo = Number(body.version_no);
    if (!id || !Number.isInteger(versionNo) || versionNo < 1) throw new Error("message_id_and_version_required");
    const atomic = await db.rpc("rim_rin_mutate_message_version", {
      p_user_id: actor.id, p_message_id: id, p_action: "restore", p_content: null, p_version_no: versionNo
    });
    if (!atomic.error) return atomic.data;
    if (atomic.error.code !== "PGRST202" && atomic.error.code !== "42883") throw atomic.error;
    // Compatibility path remains active only until the staged transaction RPC is deployed.
    const { data: message, error: messageError } = await db.from("rim_rin_messages")
      .select("id,role,content,created_at").eq("id", id).eq("user_id", actor.id).maybeSingle();
    if (messageError) throw messageError;
    if (!message) throw new Error("message_not_found");
    const { data: target, error: targetError } = await db.from("rim_rin_message_versions")
      .select("version_no,content").eq("message_id", id).eq("user_id", actor.id)
      .eq("version_no", versionNo).maybeSingle();
    if (targetError) throw targetError;
    if (!target) throw new Error("message_version_not_found");
    if (target.content !== message.content) {
      const { data: versions, error: versionsError } = await db.from("rim_rin_message_versions")
        .select("version_no,content").eq("message_id", id).eq("user_id", actor.id)
        .order("version_no", { ascending: false }).limit(1);
      if (versionsError) throw versionsError;
      const latest = versions?.[0];
      if (!latest || latest.content !== message.content) {
        const snapshot = await db.from("rim_rin_message_versions").insert({
          message_id: id, user_id: actor.id, version_no: (latest?.version_no || 0) + 1, content: message.content
        });
        if (snapshot.error) throw snapshot.error;
      }
      const { data: restored, error: restoreError } = await db.from("rim_rin_messages")
        .update({ content: target.content }).eq("id", id).eq("user_id", actor.id)
        .select("id,role,content,created_at").single();
      if (restoreError) throw restoreError;
      return { message: restored };
    }
    return { message };
  }
  if (action === "prepare_generation") {
    const settings = await getSettings(actor.id);
    const mode = ["browser","server"].includes(body.storage_mode) ? body.storage_mode : settings.storage_mode;
    let messages: Array<{ role: string; content: string }> = [];
    const source = body.source === "trigger" ? "trigger" : body.source === "own_analysis" ? "own_analysis" : body.source === "shared_analysis" ? "shared_analysis" : "chat";
    if (source === "own_analysis") {
      const id = String(body.conversation_id || "");
      if (!id) throw new Error("conversation_required");
      const { data: conversation, error: conversationError } = await db.from("conversations")
        .select("id,type,is_secret,e2e_mode").eq("id", id).maybeSingle();
      if (conversationError || !conversation || conversation.is_secret === true || conversation.e2e_mode !== "off") {
        throw new Error("protected_conversation");
      }
      const { data: membership, error: membershipError } = await db.from("conversation_members")
        .select("conversation_id").eq("conversation_id", id).eq("user_id", actor.id).maybeSingle();
      if (membershipError || !membership) throw new Error("not_a_conversation_member");
      // One-person opt-in is strictly limited to messages authored by the requesting user.
      // No other participant's message body or attachment is queried.
      const { data: ownMessages, error: ownError } = await db.from("chat_messages")
        .select("body,created_at").eq("conversation_id", id).eq("sender_id", actor.id)
        .is("encryption_version", null).is("encrypted_payload", null)
        .order("created_at", { ascending: false }).limit(80);
      if (ownError) throw ownError;
      const rows = (ownMessages || []).reverse().filter((m: any) => typeof m.body === "string" && m.body.trim());
      if (!rows.length) throw new Error("no_own_messages_to_analyze");
      messages = [
        ...rows.map((m: any) => ({ role: "user", content: String(m.body).slice(0, 6000) })),
        { role: "user", content: "Проанализируй исключительно мои собственные сообщения выше: темы, аргументацию, стиль, вопросы и динамику моих интересов. Не делай выводов о других участниках и не утверждай, что видел их сообщения. Отделяй наблюдения от гипотез." }
      ];
    } else if (source === "shared_analysis") {
      const id = String(body.conversation_id || "");
      const prompt = String(body.message || "").trim();
      if (!id || !prompt || prompt.length > 4000) throw new Error("conversation_and_analysis_prompt_required");
      const { data: conversation, error: conversationError } = await db.from("conversations")
        .select("id,type,direct_key,is_secret,e2e_mode").eq("id", id).maybeSingle();
      if (conversationError || !conversation || conversation.is_secret === true || conversation.e2e_mode !== "off") {
        throw new Error("protected_conversation");
      }
      const { data: membership, error: membershipError } = await db.from("conversation_members")
        .select("conversation_id").eq("conversation_id", id).eq("user_id", actor.id).maybeSingle();
      if (membershipError || !membership) throw new Error("not_a_conversation_member");
      const { data: botRegistry } = await db.from("rim_rin_bot_registry").select("bot_user_id").eq("id", true).maybeSingle();
      if (conversation.type === "direct" && botRegistry?.bot_user_id &&
          conversation.direct_key === [actor.id, botRegistry.bot_user_id].sort().join("_")) {
        throw new Error("rin_direct_chat_is_not_a_shared_conversation");
      }
      const { data: ownAccess, error: ownAccessError } = await db.from("rim_rin_chat_consents")
        .select("read_enabled,background_read_enabled").eq("conversation_id", id).eq("user_id", actor.id).maybeSingle();
      if (ownAccessError) throw ownAccessError;
      if (ownAccess?.read_enabled !== true) throw new Error("enable_rin_read_access_for_this_chat_first");
      const { data: botRegistry, error: botRegistryError } = await db.from("rim_rin_bot_registry")
        .select("bot_user_id").eq("id", true).maybeSingle();
      if (botRegistryError) throw botRegistryError;
      const consentStatus = await getSharedConversationConsentStatus(id, botRegistry?.bot_user_id || null);
      if (!consentStatus.allReadConsented) throw new Error("all_participants_must_enable_rin_read_access");
      const { data: liveRows, error: rowsError } = await db.from("chat_messages")
        .select("id,sender_id,body,created_at").eq("conversation_id", id)
        .is("encryption_version", null).is("encrypted_payload", null)
        .order("created_at", { ascending: false }).limit(500);
      if (rowsError) throw rowsError;
      const postReadConsentStatus = await getSharedConversationConsentStatus(id, botRegistry?.bot_user_id || null);
      if (!postReadConsentStatus.allReadConsented) throw new Error("all_participants_must_enable_rin_read_access");
      let rows = liveRows || [];
      if (consentStatus.allBackgroundReadConsented && postReadConsentStatus.allBackgroundReadConsented) {
        const { data: cachedRows, error: cacheError } = await db.from("rim_rin_shared_context")
          .select("message_id,sender_id,body,message_created_at").eq("user_id", actor.id)
          .eq("conversation_id", id).gte("captured_at", new Date(Date.now() - 30 * 86400000).toISOString())
          .order("message_created_at", { ascending: false }).limit(500);
        if (cacheError) throw cacheError;
        const merged = new Map<string, any>();
        for (const row of cachedRows || []) merged.set(String(row.message_id), {
          id: row.message_id, sender_id: row.sender_id, body: row.body, created_at: row.message_created_at
        });
        for (const row of liveRows || []) merged.set(String(row.id), row);
        rows = [...merged.values()].sort((a: any, b: any) =>
          new Date(a.created_at).getTime() - new Date(b.created_at).getTime()).slice(-500);
      }
      const transcript = rows.filter((row: any) => typeof row.body === "string" && row.body.trim());
      if (!transcript.length) throw new Error("no_plaintext_messages_to_analyze");
      const speakerLabels = new Map<string, string>();
      let remainingCharacters = 60000;
      const transcriptMessages: Array<{ role: string; content: string }> = [];
      for (const row of transcript) {
        if (remainingCharacters <= 0) break;
        const senderId = String(row.sender_id || "");
        if (!speakerLabels.has(senderId)) speakerLabels.set(senderId, "Участник " + String(speakerLabels.size + 1));
        const bodyText = String(row.body).slice(0, Math.min(1800, remainingCharacters));
        remainingCharacters -= bodyText.length;
        transcriptMessages.push({
          role: "user",
          content: "[" + speakerLabels.get(senderId) + "; " + String(row.created_at || "") + "] " + bodyText
        });
      }
      const coverageNote = transcript.length >= 500 || remainingCharacters <= 0
        ? "ОГРАНИЧЕНИЕ ОХВАТА: для анализа использована ограниченная выборка — до 500 последних доступных сообщений и не более 60 000 символов. Не утверждай, что просмотрена вся история; при необходимости прямо укажи это ограничение."
        : "ОХВАТ: использованы все доступные незашифрованные сообщения, полученные для этого запроса.";
      messages = [
        ...transcriptMessages,
        { role: "user", content: coverageNote },
        { role: "user", content: "ЗАПРОС ПОЛЬЗОВАТЕЛЯ К АНАЛИЗУ: " + prompt + "\nАнализ выполняется только по явному запросу пользователя. Не делай выводов о личности участников за пределами содержания переписки; отделяй наблюдения от гипотез." }
      ];
    } else if (mode === "server" && source === "chat") {
      const id = String(body.conversation_id || "");
      const prompt = String(body.message || "").trim();
      if (!id || !prompt || prompt.length > 12000) throw new Error("server_message_required");
      const { data: owner } = await db.from("rim_rin_conversations").select("id").eq("id", id).eq("user_id", actor.id).maybeSingle();
      if (!owner) throw new Error("chat_not_found");
      const inserted = await db.from("rim_rin_messages").insert({ conversation_id: id, user_id: actor.id, role: "user", content: prompt });
      if (inserted.error) throw inserted.error;
      await db.from("rim_rin_conversations").update({ updated_at: new Date().toISOString() }).eq("id", id).eq("user_id", actor.id);
      const { data, error } = await db.from("rim_rin_messages").select("role,content")
        .eq("conversation_id", id).eq("user_id", actor.id).order("created_at", { ascending: false }).limit(24);
      if (error) throw error;
      messages = (data || []).reverse();
    } else {
      if (!Array.isArray(body.messages) || body.messages.length < 1 || body.messages.length > 32) throw new Error("messages_required");
      messages = body.messages.map((m: any) => {
        if (!m || !["user","assistant"].includes(m.role) || typeof m.content !== "string" || !m.content.trim() || m.content.length > 12000) throw new Error("invalid_message");
        return { role: m.role, content: m.content };
      });
    }
    const quota = await reserveGeneration(actor.id, mode);
    if (!quota.allowed) return { error: "daily_limit_reached", quota };
    return { messages: [{ role: "system", content: buildSystem(settings) }, ...messages], quota, storage_mode: mode, source };
  }
  if (action === "complete_generation") {
    const mode = String(body.storage_mode || "");
    const source = body.source === "trigger" ? "trigger" : body.source === "own_analysis" ? "own_analysis" : body.source === "shared_analysis" ? "shared_analysis" : "chat";
    const answer = String(body.answer || "").trim();
    if (!answer || answer.length > 24000) throw new Error("invalid_answer");
    if (mode === "server" && source === "chat") {
      const id = String(body.conversation_id || "");
      const { data: owner } = await db.from("rim_rin_conversations").select("id").eq("id", id).eq("user_id", actor.id).maybeSingle();
      if (!owner) throw new Error("chat_not_found");
      const { error } = await db.from("rim_rin_messages").insert({ conversation_id: id, user_id: actor.id, role: "assistant", content: answer, model: String(body.model || "").slice(0, 120) });
      if (error) throw error;
      await db.from("rim_rin_conversations").update({ updated_at: new Date().toISOString() }).eq("id", id).eq("user_id", actor.id);
    }
    return { saved: mode === "server" && source === "chat" };
  }
  if (action === "feedback_submit") {
    return await submitRinFeedback({ db, actor, body });
  }
  if (action === "admin_list_feedback") {
    if (!(await isSuperadmin(actor.id))) throw new Error("owner_only");
    const { data, error } = await db.from("rim_rin_feedback")
      .select("id,user_id,message_id,conversation_id,rating,reason,response_excerpt,created_at")
      .order("created_at", { ascending: false }).limit(200);
    if (error) throw error;
    return { feedback: data || [] };
  }
  if (action === "admin_get_policy" || action === "admin_update_policy") {
    if (!(await isSuperadmin(actor.id))) throw new Error("owner_only");
    if (action === "admin_get_policy") return { policy: await getPolicy() };
    const browser = Number(body.browser_daily_limit);
    const server = Number(body.server_daily_limit);
    if (!Number.isInteger(browser) || browser < 1 || browser > 1000 || !Number.isInteger(server) || server < 1 || server > 1000) throw new Error("limits_must_be_1_to_1000");
    const { data, error } = await db.from("rim_rin_policy").update({
      browser_daily_limit: browser, server_daily_limit: server, updated_by: actor.id, updated_at: new Date().toISOString()
    }).eq("id", true).select("*").single();
    if (error) throw error;
    return { policy: data };
  }
  if (action === "list_shared_chats") return { chats: await listSharedChats(actor.id) };
  if (action === "set_background_read") {
    const id = String(body.conversation_id || "");
    const enabled = body.enabled === true;
    if (!id) throw new Error("conversation_required");
    const { data: member, error: memberError } = await db.from("conversation_members").select("conversation_id")
      .eq("conversation_id", id).eq("user_id", actor.id).maybeSingle();
    if (memberError) throw memberError;
    if (!member) throw new Error("not_a_conversation_member");
    const { data: conversation, error: conversationError } = await db.from("conversations")
      .select("id,type,is_secret,e2e_mode").eq("id", id).maybeSingle();
    if (conversationError) throw conversationError;
    if (!conversation || conversation.is_secret === true || conversation.e2e_mode !== "off") {
      throw new Error("secret_or_e2e_conversation_excluded");
    }
    if (!["direct", "group"].includes(conversation.type)) throw new Error("background_read_unsupported_conversation");
    if (enabled) {
      const { data: enabledRows, error: enabledError } = await db.from("rim_rin_chat_consents")
        .select("conversation_id").eq("user_id", actor.id).eq("background_read_enabled", true);
      if (enabledError) throw enabledError;
      if ((enabledRows || []).length >= 20 && !(enabledRows || []).some((row: any) => row.conversation_id === id)) {
        throw new Error("background_read_limit_reached");
      }
    }
    const write = enabled
      ? await db.from("rim_rin_chat_consents").upsert({
          conversation_id: id, user_id: actor.id, read_enabled: true,
          write_enabled: false, trigger_enabled: false, background_read_enabled: true,
          granted_at: new Date().toISOString(), updated_at: new Date().toISOString()
        }, { onConflict: "conversation_id,user_id" })
      : await db.from("rim_rin_chat_consents").update({
          background_read_enabled: false, updated_at: new Date().toISOString()
        }).eq("conversation_id", id).eq("user_id", actor.id);
    if (write.error) throw write.error;
    if (!enabled) {
      const { error: purgeError } = await db.from("rim_rin_shared_context").delete().eq("conversation_id", id);
      if (purgeError) throw purgeError;
    }
    const { error: auditError } = await db.from("rim_rin_chat_audit").insert({
      conversation_id: id, actor_user_id: actor.id,
      event_type: enabled ? "background_read_enabled" : "background_read_disabled"
    });
    if (auditError) throw auditError;
    const { data: bot } = await db.from("rim_rin_bot_registry").select("bot_user_id").eq("id", true).maybeSingle();
    const consentStatus = await getSharedConversationConsentStatus(id, bot?.bot_user_id || null);
    return {
      enabled,
      active: enabled && consentStatus.allBackgroundReadConsented,
      background_read_enabled: enabled && consentStatus.allBackgroundReadConsented,
      automatic_analysis: false,
      other_participant_consent_required: enabled && !consentStatus.allBackgroundReadConsented,
      participant_count: consentStatus.participantCount,
      background_read_consented_count: consentStatus.backgroundReadConsentedCount
    };
  }
  if (action === "grant_chat_access") {
    const id = String(body.conversation_id || "");
    const { data: member } = await db.from("conversation_members").select("conversation_id")
      .eq("conversation_id", id).eq("user_id", actor.id).maybeSingle();
    if (!member) throw new Error("not_a_conversation_member");
    const { data: conversation } = await db.from("conversations").select("id,is_secret,e2e_mode")
      .eq("id", id).maybeSingle();
    if (!conversation || conversation.is_secret === true || conversation.e2e_mode !== "off") {
      throw new Error("secret_or_e2e_conversation_excluded");
    }
    const enabled = body.enabled !== false;
    const { error } = enabled
      ? await db.from("rim_rin_chat_consents").upsert({
          conversation_id: id, user_id: actor.id,
          read_enabled: true, write_enabled: false, trigger_enabled: false, background_read_enabled: false,
          granted_at: new Date().toISOString(), updated_at: new Date().toISOString()
        }, { onConflict: "conversation_id,user_id" })
      : await db.from("rim_rin_chat_consents").delete().eq("conversation_id", id).eq("user_id", actor.id);
    if (error) throw error;
    if (!enabled) {
      const { error: purgeError } = await db.from("rim_rin_shared_context").delete().eq("conversation_id", id);
      if (purgeError) throw purgeError;
    }
    const { error: auditError } = await db.from("rim_rin_chat_audit").insert({
      conversation_id: id, actor_user_id: actor.id,
      event_type: enabled ? "consent_granted" : "consent_revoked"
    });
    if (auditError) throw auditError;
    const { data: bot } = await db.from("rim_rin_bot_registry").select("bot_user_id").eq("id", true).maybeSingle();
    const consentStatus = await getSharedConversationConsentStatus(id, bot?.bot_user_id || null);
    return {
      enabled,
      analysis_available: consentStatus.allReadConsented,
      other_participant_consent_required: enabled && !consentStatus.allReadConsented,
      background_read_enabled: consentStatus.allBackgroundReadConsented,
      participant_count: consentStatus.participantCount,
      read_consented_count: consentStatus.readConsentedCount,
      automatic_processing: false
    };
  }
  if (action === "revoke_chat_access") return await handleAction(actor, { action: "grant_chat_access", conversation_id: body.conversation_id, enabled: false });
  if (action === "capture_shared_message") {
    const id = String(body.conversation_id || "");
    const messageId = String(body.message_id || "");
    if (!id || !messageId) throw new Error("conversation_and_message_required");
    const { data: conversation, error: conversationError } = await db.from("conversations")
      .select("id,type,direct_key,is_secret,e2e_mode").eq("id", id).maybeSingle();
    if (conversationError) throw conversationError;
    if (!conversation || conversation.is_secret === true || conversation.e2e_mode !== "off") {
      return { captured: false, reason: "protected_conversation" };
    }
    if (!["direct", "group"].includes(conversation.type)) return { captured: false, reason: "unsupported_conversation_type" };
    const { data: membership, error: membershipError } = await db.from("conversation_members")
      .select("conversation_id").eq("conversation_id", id).eq("user_id", actor.id).maybeSingle();
    if (membershipError) throw membershipError;
    if (!membership) throw new Error("not_a_conversation_member");
    const { data: consent, error: consentError } = await db.from("rim_rin_chat_consents")
      .select("read_enabled,background_read_enabled").eq("conversation_id", id)
      .eq("user_id", actor.id).maybeSingle();
    if (consentError) throw consentError;
    if (consent?.read_enabled !== true || consent?.background_read_enabled !== true) {
      return { captured: false, reason: "background_read_not_enabled" };
    }
    const { data: bot, error: botError } = await db.from("rim_rin_bot_registry").select("bot_user_id").eq("id", true).maybeSingle();
    if (botError) throw botError;
    if (conversation.type === "direct" && bot?.bot_user_id &&
        conversation.direct_key === [actor.id, bot.bot_user_id].sort().join("_")) {
      return { captured: false, reason: "rin_direct_chat_excluded" };
    }
    const consentStatus = await getSharedConversationConsentStatus(id, bot?.bot_user_id || null);
    if (!consentStatus.allReadConsented || !consentStatus.allBackgroundReadConsented) {
      return { captured: false, reason: "participant_consent_incomplete", other_participant_consent_required: true };
    }
    const { data: message, error: messageError } = await db.from("chat_messages")
      .select("id,sender_id,body,created_at,encryption_version,encrypted_payload")
      .eq("id", messageId).eq("conversation_id", id).maybeSingle();
    if (messageError) throw messageError;
    if (!message || message.encryption_version != null || message.encrypted_payload != null ||
        typeof message.body !== "string" || !message.body.trim()) {
      return { captured: false, reason: "message_unavailable_or_encrypted" };
    }
    const { error: saveError } = await db.from("rim_rin_shared_context").upsert({
      user_id: actor.id, conversation_id: id, message_id: message.id,
      sender_id: message.sender_id, body: message.body.slice(0, 12000),
      message_created_at: message.created_at
    }, { onConflict: "user_id,message_id", ignoreDuplicates: true });
    if (saveError) throw saveError;
    const postCaptureConsentStatus = await getSharedConversationConsentStatus(id, bot?.bot_user_id || null);
    if (!postCaptureConsentStatus.allReadConsented || !postCaptureConsentStatus.allBackgroundReadConsented) {
      const { error: purgeError } = await db.from("rim_rin_shared_context").delete().eq("conversation_id", id);
      if (purgeError) throw purgeError;
      return { captured: false, reason: "participant_consent_revoked", other_participant_consent_required: true };
    }
    await db.from("rim_rin_shared_context").delete().eq("user_id", actor.id)
      .eq("conversation_id", id).lt("captured_at", new Date(Date.now() - 30 * 86400000).toISOString());
    return { captured: true, automatic_analysis: false, retention_days: 30 };
  }
  if (action === "trigger_chat") {
    const id = String(body.conversation_id || "");
    const messageId = String(body.message_id || "");
    const bot = await ensureBot();
    if (bot.is_active !== true) return { ignored: true, reason: "bot_inactive" };
    const { data: conversation } = await db.from("conversations").select("id,type,direct_key,is_secret,e2e_mode").eq("id", id).maybeSingle();
    if (!conversation || !["direct", "group"].includes(conversation.type) || conversation.is_secret === true || conversation.e2e_mode !== "off") return { ignored: true, reason: "protected_conversation" };
    const { data: install } = await db.from("rim_rin_installs").select("conversation_id,state").eq("user_id", actor.id).maybeSingle();
    const expectedDirectKey = [actor.id, bot.bot_user_id].sort().join("_");
    const isDirectRin = install?.state === "active" &&
      install.conversation_id === id &&
      conversation.type === "direct" &&
      conversation.direct_key === expectedDirectKey;
    // Shared RIM conversations are never processed by realtime triggers.
    // They can be read only through the explicit shared_analysis action.
    if (!isDirectRin) return { ignored: true, reason: "on_demand_only" };
    const { data: members, error: membersError } = await db.from("conversation_members")
      .select("user_id").eq("conversation_id", id);
    if (membersError) throw membersError;
    const memberIds = (members || []).map((x: any) => x.user_id);
    if (!memberIds.includes(actor.id)) return { ignored: true, reason: "actor_not_member" };
    if (!memberIds.includes(bot.bot_user_id)) return { ignored: true, reason: "bot_not_member" };
    // Claim before reading any message content. This prevents duplicate clients from
    // fetching the same private context while another invocation owns the lease.
    const claimToken = crypto.randomUUID();
    const claim = await db.rpc("rim_rin_claim_trigger", {
      p_message_id: messageId,
      p_conversation_id: id,
      p_actor_user_id: actor.id,
      p_claim_token: claimToken
    });
    if (claim.error) throw claim.error;
    if (claim.data !== true) return { ignored: true, reason: "duplicate_or_in_progress" };

    try {
      const { data: message, error: messageError } = await db.from("chat_messages")
        .select("id,sender_id,body,created_at")
        .eq("id", messageId).eq("conversation_id", id).maybeSingle();
      if (messageError) throw messageError;
      if (!message || message.sender_id === bot.bot_user_id) {
        await releaseTriggerClaim(messageId, claimToken);
        return { ignored: true, reason: "not_user_message" };
      }
      const { data: context, error: contextError } = await db.rpc("rim_rin_get_trigger_context", {
        p_message_id: messageId,
        p_conversation_id: id,
        p_actor_user_id: actor.id,
        p_bot_user_id: bot.bot_user_id,
        p_claim_token: claimToken
      });
      if (contextError) throw contextError;
      if (!Array.isArray(context) || context.length === 0) {
        await releaseTriggerClaim(messageId, claimToken);
        return { ignored: true, reason: "authorization_changed_before_context" };
      }
      const messages = context.map((m: any) => ({
        role: m.sender_id === bot.bot_user_id ? "assistant" : "user",
        content: String(m.body || "").slice(0, 6000)
      })).filter((m: any) => m.content);
      const settings = await getSettings(actor.id);
      const workerToken = randomToken(32);
      const tokenHash = await sha256Hex(workerToken);
      const issued = await db.rpc("rim_rin_issue_worker_token", {
        p_token_hash: tokenHash,
        p_user_id: actor.id,
        p_ttl_seconds: 240
      });
      if (issued.error || issued.data !== true) throw issued.error || new Error("rin_worker_token_issue_failed");
      const response = await fetch(RIN_WORKER + "/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + workerToken },
        body: JSON.stringify({ source: "trigger", storage_mode: settings.storage_mode, messages, stream: false, max_tokens: 900 })
      });
      if (!response.ok) {
        await releaseTriggerClaim(messageId, claimToken);
        return { ignored: true, reason: "generation_unavailable" };
      }
      const generated = await response.json();
      const answer = String(generated.response || "").trim();
      if (!answer || answer.length > 24000) {
        await releaseTriggerClaim(messageId, claimToken);
        return { ignored: true, reason: "empty_or_oversized_response" };
      }
      // Insert the reply and complete the job atomically in PostgreSQL.
      const completed = await db.rpc("rim_rin_complete_trigger", {
        p_message_id: messageId,
        p_conversation_id: id,
        p_bot_user_id: bot.bot_user_id,
        p_answer: answer,
        p_claim_token: claimToken,
        p_actor_user_id: actor.id
      });
      if (completed.error) throw completed.error;
      if (completed.data !== true) {
        // A consent change, expired lease or newer claimant invalidates this reply.
        // The token guard makes this release harmless if another worker owns the job.
        await releaseTriggerClaim(messageId, claimToken);
        return { ignored: true, reason: "claim_lost_or_authorization_changed" };
      }
      await db.from("rim_rin_chat_audit").insert({ conversation_id: id, actor_user_id: actor.id, event_type: "trigger_answered" });
      return { answered: true };
    } catch (error) {
      await releaseTriggerClaim(messageId, claimToken);
      throw error;
    }
  }
  throw new Error("unsupported_action");
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers });
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  try {
    const body = await parse(req);
    if (!body || typeof body !== "object") return json({ error: "invalid_json" }, 400);
    const actor = await resolveActor(req, String(body.action || ""));
    if (!actor) return json({ error: "unauthorized" }, 401);
    const result = await handleAction(actor, body);
    if ((result as any)?.error === "daily_limit_reached") return json(result, 429);
    return json({ ok: true, result });
  } catch (error) {
    const message = error instanceof Error ? error.message : "rin_request_failed";
    const forbidden = new Set([
      "owner_only", "not_a_conversation_member", "protected_conversation",
      "rin_direct_chat_is_not_a_shared_conversation", "secret_or_e2e_conversation_excluded",
      "enable_rin_read_access_for_this_chat_first", "all_participants_must_enable_rin_read_access",
      "background_read_limit_reached", "background_read_unsupported_conversation"
    ]);
    const status = message === "request_too_large" ? 413 : message === "background_read_limit_reached" ? 409 : forbidden.has(message) ? 403 : message === "chat_not_found" ? 404 :
      message.includes("required") || message.startsWith("invalid") ? 400 : 500;
    console.error("rim-rin", message);
    return json({ error: message.slice(0, 160) }, status);
  }
});
