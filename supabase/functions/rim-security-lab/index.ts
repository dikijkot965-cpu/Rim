import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
const url=Deno.env.get("SUPABASE_URL")||"";
const serviceKey=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")||"";
if(!url||!serviceKey) throw new Error("Supabase service configuration is unavailable.");
const db=createClient(url,serviceKey,{auth:{persistSession:false,autoRefreshToken:false}});
const corsHeaders={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, apikey, content-type"};
const headers={...corsHeaders,"Access-Control-Allow-Methods":"POST, OPTIONS","Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store"};
const json=(value:unknown,status=200)=>new Response(JSON.stringify(value),{status,headers});
async function authorize(req:Request){
 const jwt=(req.headers.get("authorization")||"").replace(/^Bearer\s+/i,"");
 if(!jwt)return {error:"unauthorized",status:401} as const;
 const {data:auth,error:authError}=await db.auth.getUser(jwt);
 if(authError||!auth.user)return {error:"unauthorized",status:401} as const;
 const configuredOwner=Deno.env.get("RIM_OWNER_USER_ID")||"";
 if(configuredOwner&&auth.user.id===configuredOwner)return {user:auth.user} as const;
 const {data:roles,error:roleError}=await db.from("app_user_roles").select("role").eq("user_id",auth.user.id).eq("role","superadmin").limit(1);
 if(roleError){console.error("security_lab.role_lookup_failed",roleError.message);return {error:"authorization_check_failed",status:500} as const;}
 if(!(Array.isArray(roles)&&roles.length>0))return {error:"owner_only",status:403} as const;
 return {user:auth.user} as const;
}
Deno.serve(async req=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers});
 if(req.method!=="POST")return json({error:"method_not_allowed"},405);
 try{
  const access=await authorize(req);
  if("error" in access)return json({error:access.error},access.status);
  const raw=await req.text();
  if(new TextEncoder().encode(raw).length>2048)return json({error:"request_too_large"},413);
  let parsed:unknown;
  try{parsed=JSON.parse(raw);}catch{return json({error:"invalid_json"},400);}
  if(!parsed||typeof parsed!=="object"||Array.isArray(parsed))return json({error:"invalid_json"},400);
  const body=parsed as Record<string,unknown>;
  if(body.action==="list"){
   const {data,error}=await db.from("rim_security_audit_runs").select("id,status,summary,checks,duration_ms,audit_version,created_at").order("created_at",{ascending:false}).limit(20);
   if(error){console.error("security_lab.history_failed",error.message);return json({error:"security_audit_history_failed"},500);}
   return json({ok:true,result:{runs:Array.isArray(data)?data:[]}});
  }
  if(body.action!=="run")return json({error:"invalid_action"},400);
  const since=new Date(Date.now()-60_000).toISOString();
  const {count:recentRuns,error:rateError}=await db.from("rim_security_audit_runs")
    .select("id",{count:"exact",head:true})
    .eq("initiated_by",access.user.id)
    .gte("created_at",since);
  if(rateError){console.error("security_lab.rate_check_failed",rateError.message);return json({error:"security_audit_rate_check_failed"},500);}
  if((recentRuns||0)>=5)return json({error:"security_audit_rate_limited"},429);
  const started=Date.now();
  const {data:snapshot,error:snapshotError}=await db.rpc("rim_security_lab_snapshot");
  if(snapshotError||!Array.isArray(snapshot?.checks)||snapshot.checks.length===0){
   console.error("security_lab.snapshot_failed",snapshotError?.message||"invalid_snapshot");
   return json({error:"security_snapshot_failed"},500);
  }
  const checks=snapshot.checks;
  const errors=checks.filter((x:Record<string,unknown>)=>x.status==="error").length;
  const warnings=checks.filter((x:Record<string,unknown>)=>x.status==="warning").length;
  const duration=Math.max(0,Math.min(600000,Date.now()-started));
  const status=errors>0?"error":warnings>0?"warning":"ok";
  const summary={total:checks.length,passed:checks.filter((x:Record<string,unknown>)=>x.status==="ok").length,warnings,errors,scope:"read-only PostgreSQL security posture; no exploit payloads or data mutations",audit_version:String(snapshot.version||"security-posture-v1")};
  const {data:saved,error:saveError}=await db.from("rim_security_audit_runs").insert({initiated_by:access.user.id,status,summary,checks,duration_ms:duration,audit_version:String(snapshot.version||"security-posture-v1")}).select("id,created_at").single();
  if(saveError||!saved?.id){console.error("security_lab.persist_failed",saveError?.message||"missing_run_id");return json({error:"security_audit_persist_failed"},500);}
  return json({ok:true,result:{status,summary,checks,run_id:saved.id,created_at:saved.created_at,persisted:true}});
 }catch(error){
  console.error("security_lab.failed",error instanceof Error?error.message:"unknown");
  return json({error:"security_audit_failed"},500);
 }
});
