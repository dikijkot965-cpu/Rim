import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const admin = createClient(SUPABASE_URL, SERVICE, { auth: { persistSession: false } });

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Content-Type": "application/json; charset=utf-8",
};
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: cors });
const sha = async (s: string) => {
  const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, "0")).join("");
};
const random = (n = 32) => {
  const b = crypto.getRandomValues(new Uint8Array(n));
  return btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
};
const bearer = (req: Request) => (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
async function authUser(req: Request) {
  const token = bearer(req);
  if (!token) return null;
  const { data, error } = await admin.auth.getUser(token);
  return error || !data.user ? null : data.user;
}
async function isAdmin(userId: string) {
  const { data } = await admin.from("app_user_roles").select("role").eq("user_id", userId).maybeSingle();
  return data?.role === "superadmin";
}
async function getToken(req: Request) {
  const raw = bearer(req);
  if (!raw) return null;
  const { data } = await admin.from("rim_id_access_tokens").select("id,client_id,user_id,scopes,expires_at,revoked_at").eq("token_hash", await sha(raw)).maybeSingle();
  if (!data || data.revoked_at || new Date(data.expires_at).getTime() <= Date.now()) return null;
  const {data:client}=await admin.from("rim_id_clients").select("enabled").eq("client_id",data.client_id).maybeSingle();
  if(!client?.enabled)return null;
  await admin.from("rim_id_access_tokens").update({ last_used_at: new Date().toISOString() }).eq("id", data.id);
  return data;
}
const has = (token: any, scope: string) => Array.isArray(token?.scopes) && token.scopes.includes(scope);
const MAX_REQUEST_BODY_BYTES = 32 * 1024;
const parse = async (req: Request) => {
  const declaredLength = req.headers.get("content-length");
  if (declaredLength !== null) {
    const size = Number(declaredLength);
    if (!Number.isSafeInteger(size) || size < 0) throw new Error("invalid_content_length");
    if (size > MAX_REQUEST_BODY_BYTES) throw new Error("request_too_large");
  }
  const reader = req.body?.getReader();
  if (!reader) return {};
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_REQUEST_BODY_BYTES) {
        await reader.cancel().catch(() => undefined);
        throw new Error("request_too_large");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  try {
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return {};
  }
};

const b64urlBytes = (input: Uint8Array) => btoa(String.fromCharCode(...input)).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/g,"");
const b64urlJson = (value: unknown) => b64urlBytes(new TextEncoder().encode(JSON.stringify(value)));
let signingKeyCache: { kid: string; privateKey: CryptoKey; publicJwk: JsonWebKey } | null = null;
async function getSigningKey() {
  if (signingKeyCache) return signingKeyCache;
  let { data } = await admin.from("rim_id_signing_keys").select("kid,private_jwk,public_jwk").eq("id","primary").maybeSingle();
  if (!data) {
    const pair = await crypto.subtle.generateKey({ name:"RSASSA-PKCS1-v1_5", modulusLength:2048, publicExponent:new Uint8Array([1,0,1]), hash:"SHA-256" }, true, ["sign","verify"]);
    const privateJwk = await crypto.subtle.exportKey("jwk", pair.privateKey);
    const publicJwk = await crypto.subtle.exportKey("jwk", pair.publicKey);
    const kid = random(16);
    Object.assign(privateJwk,{kid,alg:"RS256",use:"sig",key_ops:["sign"]});
    Object.assign(publicJwk,{kid,alg:"RS256",use:"sig",key_ops:["verify"]});
    const { error } = await admin.from("rim_id_signing_keys").insert({id:"primary",kid,private_jwk:privateJwk,public_jwk:publicJwk});
    if (error) {
      const retry = await admin.from("rim_id_signing_keys").select("kid,private_jwk,public_jwk").eq("id","primary").maybeSingle();
      if (!retry.data) throw error;
      data = retry.data;
    } else data = {kid,private_jwk:privateJwk,public_jwk:publicJwk};
  }
  const privateKey = await crypto.subtle.importKey("jwk",data.private_jwk,{name:"RSASSA-PKCS1-v1_5",hash:"SHA-256"},false,["sign"]);
  signingKeyCache = {kid:data.kid,privateKey,publicJwk:data.public_jwk as JsonWebKey};
  return signingKeyCache;
}
async function createIdToken(clientId:string,userId:string,scopes:string[],accessToken:string,nonce:string|null) {
  const key = await getSigningKey();
  const now = Math.floor(Date.now()/1000);
  const issuer = SUPABASE_URL + "/functions/v1/rim-id";
  const [{data:profile},{data:authData}] = await Promise.all([
    admin.from("profiles").select("username,display_name,avatar_url").eq("id",userId).maybeSingle(),
    admin.auth.admin.getUserById(userId)
  ]);
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(accessToken)));
  const claims:any = {iss:issuer,sub:userId,aud:clientId,iat:now,exp:now+3600,auth_time:now,at_hash:b64urlBytes(digest.slice(0,16))};
  if(nonce)claims.nonce=nonce;
  if(scopes.includes("profile")){
    if(profile?.display_name)claims.name=profile.display_name;
    if(profile?.username)claims.preferred_username=profile.username;
    if(profile?.avatar_url)claims.picture=profile.avatar_url;
  }
  if(scopes.includes("email") && authData?.user?.email){
    claims.email=authData.user.email;
    claims.email_verified=!!authData.user.email_confirmed_at;
  }
  const head=b64urlJson({alg:"RS256",typ:"JWT",kid:key.kid});
  const payload=b64urlJson(claims);
  const input=head+"."+payload;
  const signature=await crypto.subtle.sign("RSASSA-PKCS1-v1_5",key.privateKey,new TextEncoder().encode(input));
  return input+"."+b64urlBytes(new Uint8Array(signature));
}
async function issueTokenSet(clientId:string,userId:string,scopes:string[],nonce:string|null=null) {
  const access=random(40), refresh=random(48);
  const accessExpires=new Date(Date.now()+60*60*1000).toISOString();
  const refreshExpires=new Date(Date.now()+30*24*60*60*1000).toISOString();
  const {error:ae}=await admin.from("rim_id_access_tokens").insert({token_hash:await sha(access),client_id:clientId,user_id:userId,scopes,expires_at:accessExpires});
  if(ae)return json({error:"token_issue_failed"},500);
  const {error:re}=await admin.from("rim_id_refresh_tokens").insert({token_hash:await sha(refresh),client_id:clientId,user_id:userId,scopes,expires_at:refreshExpires});
  if(re){await admin.from("rim_id_access_tokens").delete().eq("token_hash",await sha(access));return json({error:"refresh_token_issue_failed"},500);}
  let id_token:string|undefined;
  if(scopes.includes("openid")){try{id_token=await createIdToken(clientId,userId,scopes,access,nonce);}catch(e){console.error("RIM ID signing error",e);return json({error:"id_token_issue_failed"},500);}}
  return json({access_token:access,refresh_token:refresh,id_token,token_type:"Bearer",expires_in:3600,refresh_expires_in:2592000,scope:scopes.join(" "),user_id:userId});
}


Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const path = new URL(req.url).pathname.split("/").filter(Boolean).pop() || "";
  try {
    const pathname = new URL(req.url).pathname;
    const issuer = SUPABASE_URL + "/functions/v1/rim-id";
    if (req.method === "GET" && (path === "jwks" || pathname.endsWith("/.well-known/jwks.json"))) {
      const key = await getSigningKey();
      return json({keys:[key.publicJwk]});
    }
    if (req.method === "GET" && (path === "openid-configuration" || pathname.endsWith("/.well-known/openid-configuration"))) {
      return json({issuer,authorization_endpoint:issuer+"/authorize",token_endpoint:issuer+"/token",userinfo_endpoint:issuer+"/userinfo",revocation_endpoint:issuer+"/revoke",jwks_uri:issuer+"/jwks",response_types_supported:["code"],grant_types_supported:["authorization_code","refresh_token"],subject_types_supported:["public"],id_token_signing_alg_values_supported:["RS256"],scopes_supported:["openid","profile","email","messenger.read","messenger.write"],token_endpoint_auth_methods_supported:["none","client_secret_post"],code_challenge_methods_supported:["S256"],claims_supported:["sub","iss","aud","exp","iat","auth_time","nonce","name","preferred_username","picture","email","email_verified","at_hash"]});
    }

    if (path === "client" && req.method === "GET") {
      const q = new URL(req.url).searchParams;
      const clientId = q.get("client_id");
      const redirectUri = q.get("redirect_uri");
      if (!clientId || !redirectUri) return json({ error: "invalid_request" }, 400);
      const { data: client } = await admin.from("rim_id_clients").select("client_id,client_name,redirect_uris,allowed_scopes,enabled").eq("client_id", clientId).eq("enabled", true).maybeSingle();
      if (!client || !client.redirect_uris.includes(redirectUri)) return json({ error: "invalid_client_or_redirect_uri" }, 400);
      return json({ client_id: client.client_id, client_name: client.client_name, allowed_scopes: client.allowed_scopes });
    }

    if (path === "authorize" && req.method === "POST") {
      const user = await authUser(req);
      if (!user) return json({ error: "login_required" }, 401);
      const b = await parse(req);
      const { client_id, redirect_uri, code_challenge, code_challenge_method = "S256", scopes = ["openid", "profile"], nonce = null } = b;
      if (!client_id || !redirect_uri || !/^[A-Za-z0-9_-]{43,128}$/.test(code_challenge || "") || code_challenge_method !== "S256") return json({ error: "invalid_request" }, 400);
      const { data: client } = await admin.from("rim_id_clients").select("*").eq("client_id", client_id).eq("enabled", true).maybeSingle();
      if (!client || !client.redirect_uris.includes(redirect_uri)) return json({ error: "invalid_client_or_redirect_uri" }, 400);
      if(!Array.isArray(scopes) || scopes.some((s:unknown)=>typeof s!=="string")) return json({error:"invalid_scope"},400);
      const allowed = (scopes as string[]).filter(s => client.allowed_scopes.includes(s));
      if (!allowed.includes("openid")) allowed.unshift("openid");
      const code = random(32);
      const { error } = await admin.from("rim_id_authorization_codes").insert({
        code_hash: await sha(code), client_id, user_id: user.id, redirect_uri,
        scopes: allowed, code_challenge, code_challenge_method: "S256", nonce: nonce ? String(nonce).slice(0,256) : null,
        expires_at: new Date(Date.now() + 5 * 60 * 1000).toISOString()
      });
      if (error) return json({ error: "authorization_failed" }, 500);
      const target = new URL(redirect_uri);
      target.searchParams.set("code", code);
      if (b.state) target.searchParams.set("state", String(b.state));
      return json({ redirect_to: target.toString(), expires_in: 300 });
    }

    if (path === "token" && req.method === "POST") {
      const b = await parse(req);
      if (!b.client_id || !b.grant_type) return json({ error: "invalid_request" }, 400);
      const { data: client } = await admin.from("rim_id_clients").select("*").eq("client_id", b.client_id).eq("enabled", true).maybeSingle();
      if (!client) return json({ error: "invalid_client" }, 401);
      if (client.client_type === "confidential") {
        const secret = b.client_secret || bearer(req);
        if (!secret || await sha(secret) !== client.client_secret_hash) return json({ error: "invalid_client" }, 401);
      }
      if (b.grant_type === "refresh_token") {
        if (!b.refresh_token) return json({ error: "invalid_request" }, 400);
        const { data: oldRefresh } = await admin.from("rim_id_refresh_tokens").select("*").eq("token_hash",await sha(String(b.refresh_token))).eq("client_id",b.client_id).is("revoked_at",null).gt("expires_at",new Date().toISOString()).maybeSingle();
        if (!oldRefresh) return json({ error: "invalid_grant" }, 400);
        const { data: consumed } = await admin.from("rim_id_refresh_tokens").update({revoked_at:new Date().toISOString(),last_used_at:new Date().toISOString()}).eq("id",oldRefresh.id).is("revoked_at",null).select("id").maybeSingle();
        if (!consumed) return json({ error: "invalid_grant" }, 400);
        return await issueTokenSet(b.client_id,oldRefresh.user_id,oldRefresh.scopes,null);
      }
      if (b.grant_type !== "authorization_code" || !b.code || !b.redirect_uri || !b.code_verifier) return json({ error: "unsupported_grant_type_or_invalid_request" }, 400);
      const codeHash = await sha(String(b.code));
      const { data: row } = await admin.from("rim_id_authorization_codes").select("*").eq("code_hash", codeHash).eq("client_id", b.client_id).eq("redirect_uri", b.redirect_uri).is("used_at", null).gt("expires_at", new Date().toISOString()).maybeSingle();
      if (!row) return json({ error: "invalid_grant" }, 400);
      const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(String(b.code_verifier)));
      const challenge = btoa(String.fromCharCode(...new Uint8Array(digest))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
      if (challenge !== row.code_challenge) return json({ error: "invalid_grant" }, 400);
      const { data: consumed } = await admin.from("rim_id_authorization_codes").update({ used_at: new Date().toISOString() }).eq("id", row.id).is("used_at", null).select("id").maybeSingle();
      if (!consumed) return json({ error: "invalid_grant" }, 400);
      return await issueTokenSet(b.client_id,row.user_id,row.scopes,row.nonce||null);
    }

    if (path === "userinfo" && req.method === "GET") {
      const t = await getToken(req);
      if (!t || !has(t, "openid")) return json({ error: "invalid_token" }, 401);
      const result:any = { sub:t.user_id };
      if(has(t,"profile")){
        const {data:profile}=await admin.from("profiles").select("username,display_name,avatar_url").eq("id",t.user_id).maybeSingle();
        if(profile?.display_name)result.name=profile.display_name;
        if(profile?.username)result.preferred_username=profile.username;
        if(profile?.avatar_url)result.picture=profile.avatar_url;
      }
      if(has(t,"email")){const {data:u}=await admin.auth.admin.getUserById(t.user_id);if(u?.user?.email){result.email=u.user.email;result.email_verified=!!u.user.email_confirmed_at;}}
      return json(result);
    }

    if (path === "conversations" && req.method === "GET") {
      const t = await getToken(req);
      if (!t || !has(t, "messenger.read")) return json({ error: "insufficient_scope" }, 403);
      const { data: memberships, error } = await admin.from("conversation_members").select("conversation_id,joined_at").eq("user_id", t.user_id);
      if (error) return json({ error: "query_failed" }, 500);
      const ids = (memberships || []).map(x => x.conversation_id);
      if (!ids.length) return json({ conversations: [] });
      const { data } = await admin.from("conversations").select("id,type,title,created_at,avatar_path").in("id", ids).order("created_at", { ascending: false }).limit(100);
      return json({ conversations: data || [] });
    }

    if (path === "conversations" && req.method === "POST") {
      const t = await getToken(req);
      if (!t || !has(t, "messenger.write")) return json({ error: "insufficient_scope" }, 403);
      const b = await parse(req);
      const participants = [...new Set([t.user_id, ...(Array.isArray(b.participant_ids) ? b.participant_ids : [])].map(String))];
      if (participants.length < 2 || participants.length > 50) return json({ error: "two_to_fifty_participants_required" }, 400);
      const { data: profiles, error: profileError } = await admin.from("profiles").select("id").in("id", participants);
      if (profileError || (profiles || []).length !== participants.length) return json({ error: "participant_not_found" }, 400);
      if (participants.length === 2) {
        const pairKey = [...participants].sort().join("_");
        let { data: conv } = await admin.from("conversations").select("id").eq("direct_key", pairKey).maybeSingle();
        if (!conv) {
          const { data: created, error } = await admin.from("conversations").insert({ type: "direct", direct_key: pairKey }).select("id").single();
          if (error) return json({ error: "conversation_create_failed" }, 500);
          conv = created;
        }
        const rows = participants.map(user_id => ({ conversation_id: conv.id, user_id }));
        const { error: memberError } = await admin.from("conversation_members").upsert(rows, { onConflict: "conversation_id,user_id", ignoreDuplicates: true });
        if (memberError) return json({ error: "membership_create_failed" }, 500);
        return json({ conversation_id: conv.id, type: "direct" }, 201);
      }
      const title = String(b.title || "Групповая беседа").trim().slice(0, 100) || "Групповая беседа";
      const { data: conv, error } = await admin.from("conversations").insert({ type: "group", title }).select("id").single();
      if (error) return json({ error: "conversation_create_failed" }, 500);
      const rows = participants.map(user_id => ({ conversation_id: conv.id, user_id }));
      const { error: memberError } = await admin.from("conversation_members").insert(rows);
      if (memberError) {
        await admin.from("conversations").delete().eq("id", conv.id);
        return json({ error: "membership_create_failed" }, 500);
      }
      return json({ conversation_id: conv.id, type: "group" }, 201);
    }

    if (path === "messages" && req.method === "GET") {
      const t = await getToken(req);
      if (!t || !has(t, "messenger.read")) return json({ error: "insufficient_scope" }, 403);
      const conversationId = new URL(req.url).searchParams.get("conversation_id");
      if (!conversationId) return json({ error: "conversation_id_required" }, 400);
      const { data: member } = await admin.from("conversation_members").select("conversation_id").eq("conversation_id", conversationId).eq("user_id", t.user_id).maybeSingle();
      if (!member) return json({ error: "forbidden" }, 403);
      const { data, error } = await admin.from("chat_messages").select("id,conversation_id,sender_id,body,image_path,reply_to_message_id,created_at,edited_at,sticker_id").eq("conversation_id", conversationId).order("created_at", { ascending: false }).limit(100);
      if (error) return json({ error: "query_failed" }, 500);
      return json({ messages: (data || []).reverse() });
    }

    if (path === "messages" && req.method === "POST") {
      const t = await getToken(req);
      if (!t || !has(t, "messenger.write")) return json({ error: "insufficient_scope" }, 403);
      const b = await parse(req);
      if (!b.conversation_id || typeof b.body !== "string" || !b.body.trim() || b.body.length > 4000) return json({ error: "invalid_message" }, 400);
      const { data: member } = await admin.from("conversation_members").select("conversation_id").eq("conversation_id", b.conversation_id).eq("user_id", t.user_id).maybeSingle();
      if (!member) return json({ error: "forbidden" }, 403);
      const { data, error } = await admin.from("chat_messages").insert({ conversation_id: b.conversation_id, sender_id: t.user_id, body: b.body.trim(), reply_to_message_id: b.reply_to_message_id || null }).select("id,conversation_id,sender_id,body,created_at").single();
      if (error) return json({ error: "send_failed" }, 500);
      return json({ message: data }, 201);
    }

    if (path === "revoke" && req.method === "POST") {
      const b = await parse(req);
      const raw = String(b.token || bearer(req) || "");
      if (!raw) return json({ error: "invalid_token" }, 401);
      const hash = await sha(raw);
      const a = await admin.from("rim_id_access_tokens").update({ revoked_at: new Date().toISOString() }).eq("token_hash",hash).is("revoked_at",null);
      const r = await admin.from("rim_id_refresh_tokens").update({ revoked_at: new Date().toISOString() }).eq("token_hash",hash).is("revoked_at",null);
      return a.error || r.error ? json({ error: "revoke_failed" }, 500) : json({ revoked: true });
    }

    if (path === "admin" && req.method === "GET") {
      const user = await authUser(req);
      if (!user || !(await isAdmin(user.id))) return json({ error: "forbidden" }, 403);
      const { data, error } = await admin.from("rim_id_clients").select("id,client_id,client_name,redirect_uris,allowed_scopes,client_type,enabled,created_at").order("created_at", { ascending: false });
      return error ? json({ error: "load_failed" }, 500) : json({ clients: data || [] });
    }

    if (path === "admin" && req.method === "POST") {
      const user = await authUser(req);
      if (!user || !(await isAdmin(user.id))) return json({ error: "forbidden" }, 403);
      const b = await parse(req);
      const action = b.action;
      if (action === "create") {
        const name = String(b.client_name || "").trim().slice(0, 80);
        const redirects = Array.isArray(b.redirect_uris) ? b.redirect_uris.map((x: unknown) => String(x).trim()).filter(Boolean) : [];
        if (!name || !redirects.length || redirects.some((x: string) => !/^https:\/\//i.test(x))) return json({ error: "name_and_https_redirect_uris_required" }, 400);
        const clientId = "rim_" + random(18);
        const type = b.client_type === "confidential" ? "confidential" : "public";
        const secret = type === "confidential" ? random(36) : null;
        const scopes = ["openid", "profile", "email", "messenger.read", "messenger.write"];
        const { error } = await admin.from("rim_id_clients").insert({
          client_id: clientId, client_secret_hash: secret ? await sha(secret) : null, client_name: name,
          redirect_uris: redirects, allowed_scopes: scopes, client_type: type, created_by: user.id
        });
        if (error) return json({ error: "client_create_failed", detail: error.message }, 500);
        await admin.from("rim_external_integrations").insert({ client_id: clientId, display_name: name });
        return json({ client_id: clientId, client_secret: secret, client_type: type, allowed_scopes: scopes }, 201);
      }
      if (action === "set_enabled" && b.client_id) {
        const { error } = await admin.from("rim_id_clients").update({ enabled: !!b.enabled, updated_at: new Date().toISOString() }).eq("client_id", b.client_id);
        await admin.from("rim_external_integrations").update({ status: b.enabled ? "active" : "paused", updated_at: new Date().toISOString() }).eq("client_id", b.client_id);
        return error ? json({ error: "update_failed" }, 500) : json({ updated: true });
      }
      if (action === "delete" && b.client_id) {
        const { error } = await admin.from("rim_id_clients").delete().eq("client_id", b.client_id);
        return error ? json({ error: "delete_failed" }, 500) : json({ deleted: true });
      }
      return json({ error: "unknown_action" }, 400);
    }

    return json({ error: "not_found" }, 404);
  } catch (e) {
    const message = e instanceof Error ? e.message : "";
    if (message === "request_too_large") return json({ error: "request_too_large" }, 413);
    if (message === "invalid_content_length") return json({ error: "invalid_content_length" }, 400);
    console.error("RIM ID provider error", e);
    return json({ error: "internal_error" }, 500);
  }
});