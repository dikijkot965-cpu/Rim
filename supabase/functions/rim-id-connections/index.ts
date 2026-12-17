import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
const url = Deno.env.get("SUPABASE_URL")!;
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const admin = createClient(url, serviceKey, { auth: { persistSession: false } });
const cors = {"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, apikey, content-type","Access-Control-Allow-Methods":"GET, POST, OPTIONS","Content-Type":"application/json; charset=utf-8"};
const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:cors});
const bearer=(req:Request)=>(req.headers.get("authorization")||"").replace(/^Bearer\s+/i,"");
async function currentUser(req:Request){const token=bearer(req);if(!token)return null;const {data,error}=await admin.auth.getUser(token);return error?null:data.user;}
Deno.serve(async(req:Request)=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
 try{
  const user=await currentUser(req);if(!user)return json({error:"login_required"},401);
  if(req.method==="GET"){
   const {data:tokens,error}=await admin.from("rim_id_refresh_tokens").select("id,client_id,scopes,created_at,last_used_at,expires_at").eq("user_id",user.id).is("revoked_at",null).gt("expires_at",new Date().toISOString()).order("last_used_at",{ascending:false,nullsFirst:false});
   if(error)return json({error:"load_failed"},500);
   const ids=[...new Set((tokens||[]).map(x=>x.client_id))];
   const {data:clients}=ids.length?await admin.from("rim_id_clients").select("client_id,client_name,enabled").in("client_id",ids):{data:[] as any[]};
   const map=new Map((clients||[]).map(c=>[c.client_id,c]));
   return json({connections:(tokens||[]).map(t=>({id:t.id,client_id:t.client_id,client_name:map.get(t.client_id)?.client_name||"Приложение",enabled:map.get(t.client_id)?.enabled===true,scopes:t.scopes,created_at:t.created_at,last_used_at:t.last_used_at,expires_at:t.expires_at}))});
  }
  if(req.method==="POST"){
   let body:any={};try{body=await req.json();}catch{return json({error:"invalid_json"},400);}
   const clientId=String(body.client_id||"").trim();if(!clientId)return json({error:"client_id_required"},400);
   const now=new Date().toISOString();
   const [a,r]=await Promise.all([
    admin.from("rim_id_access_tokens").update({revoked_at:now}).eq("user_id",user.id).eq("client_id",clientId).is("revoked_at",null).select("id"),
    admin.from("rim_id_refresh_tokens").update({revoked_at:now}).eq("user_id",user.id).eq("client_id",clientId).is("revoked_at",null).select("id")
   ]);
   if(a.error||r.error)return json({error:"revoke_failed"},500);
   return json({revoked:(a.data||[]).length+(r.data||[]).length,client_id:clientId});
  }
  return json({error:"method_not_allowed"},405);
 }catch(error){console.error("RIM ID connection manager:",error);return json({error:"internal_error"},500);}
});