import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
const url=Deno.env.get("SUPABASE_URL")!;
const serviceKey=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const db=createClient(url,serviceKey,{auth:{persistSession:false,autoRefreshToken:false}});
const headers={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, apikey, content-type, x-client-info","Access-Control-Allow-Methods":"POST, OPTIONS","Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store"};
const json=(v:unknown,s=200)=>new Response(JSON.stringify(v),{status:s,headers});
const encoder=new TextEncoder();
function obj(v:unknown):Record<string,unknown>{if(!v||typeof v!=="object"||Array.isArray(v))throw new Error("invalid_object");return v as Record<string,unknown>}
function str(v:unknown,n:string,max=400000):string{if(typeof v!=="string"||!v||v.length>max)throw new Error("invalid_"+n);return v}
function dec(v:string):Uint8Array{const x=v.replaceAll("-","+").replaceAll("_","/");const p=x+"=".repeat((4-x.length%4)%4);const b=atob(p);return Uint8Array.from(b,c=>c.charCodeAt(0))}
function encUrl(v:Uint8Array):string{let b="";for(const x of v)b+=String.fromCharCode(x);return btoa(b).replaceAll("+","-").replaceAll("/","_").replace(/=+$/g,"")}
function decUrl(v:string):Uint8Array{if(!/^[A-Za-z0-9_-]+$/.test(v))throw new Error("invalid_base64url");const bytes=dec(v);if(encUrl(bytes)!==v)throw new Error("invalid_base64url");return bytes}
async function hash(v:string):Promise<string>{const b=new Uint8Array(await crypto.subtle.digest("SHA-256",encoder.encode(v)));return [...b].map(x=>x.toString(16).padStart(2,"0")).join("")}
async function redeemChallenge(userId:string,address:string,deviceId:number,expiresAt:number,token:string,envelope:string,publicKey:string):Promise<Uint8Array>{
 const tokenHash=await hash(token),envelopeHash=await hash(envelope);
 return encoder.encode(["RIM-E2E-DEVICE-LINK-REDEEM-V1",userId,address,String(deviceId),String(expiresAt),tokenHash,envelopeHash,publicKey].join("\n"));
}
async function user(req:Request){const jwt=(req.headers.get("authorization")||"").replace(/^Bearer\s+/i,"");if(!jwt)throw new Error("unauthorized");const {data,error}=await db.auth.getUser(jwt);if(error||!data.user)throw new Error("unauthorized");return data.user}
function status(m:string){if(m==="unauthorized")return 401;if(m==="owner_mismatch"||m.includes("signature_invalid")||m==="secondary_device_requires_link_approval"||m==="primary_device_approval_key_required"||m==="primary_device_not_active"||m==="primary_device_key_enrollment_requires_single_device"||m==="primary_device_approval_key_mismatch")return 403;if(m.includes("not_found")||m.includes("expired")||m==="identity_not_found")return 404;if(m==="device_limit_reached"||m==="primary_device_approval_key_already_bound"||m==="device_link_approval_key_reused")return 409;return 400}
Deno.serve(async req=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers});
 if(req.method!=="POST")return json({error:"method_not_allowed"},405);
 try{
  const u=await user(req);const actor=u.id;const raw=await req.text();if(encoder.encode(raw).length>500000)return json({error:"request_too_large"},413);
  const body=obj(JSON.parse(raw));const action=str(body.action,"action",48);
  if(body.userId!==undefined&&String(body.userId)!==actor)return json({error:"owner_mismatch"},403);
  if(action==="get_primary_key"){
   const {data,error}=await db.from("rim_e2e_relay_devices").select("device_link_approval_public_key").eq("user_id",actor).eq("device_id",1).eq("status","active").eq("enabled",true).eq("registered",true).maybeSingle();
   if(error)throw new Error("primary_device_approval_key_lookup_failed");
   return json({result:{deviceId:1,publicKey:data?.device_link_approval_public_key||null}});
  }
  if(action==="set_primary_key"){
   const publicKey=str(body.publicKey,"primary_approval_public_key",64),identityProof=str(body.identityProof,"identity_proof",128);
   if(decUrl(publicKey).length!==32||decUrl(identityProof).length!==64)throw new Error("invalid_primary_device_approval_key");
   const {data:ir,error:ie}=await db.from("rim_e2e_relay_identities").select("identity").eq("user_id",actor).eq("identity_type","aci").maybeSingle();
   if(ie||!ir?.identity)throw new Error("identity_not_found");
   const identity=obj(ir.identity),identityPub=dec(str(identity.ed25519PublicKey,"identity_public_key",64));
   if(identityPub.length!==32)throw new Error("invalid_identity_public_key");
   const challenge=encoder.encode(["RIM-E2E-DEVICE-LINK-PRIMARY-KEY-ENROLL-V1",actor,"1",publicKey].join("\n"));
   const key=await crypto.subtle.importKey("raw",identityPub,{name:"Ed25519"},false,["verify"]);
   if(!await crypto.subtle.verify({name:"Ed25519"},key,decUrl(identityProof),challenge))return json({error:"primary_device_key_enrollment_signature_invalid"},403);
   const {data,error}=await db.rpc("rim_e2e_relay_set_primary_device_link_key",{p_user_id:actor,p_public_key:publicKey});
   if(error)throw new Error(error.message||"primary_device_approval_key_registration_failed");
   return json({result:{deviceId:Number(data.device_id),publicKey:String(data.public_key)}});
  }
  if(action==="begin"){
   const address=str(body.address,"address",32),x=str(body.x25519PublicKey,"x25519_public_key",64),kem=str(body.kemPublicKey,"kem_public_key",2048),approval=str(body.deviceLinkApprovalPublicKey,"device_link_approval_public_key",64);
   if(decUrl(address).length!==16||decUrl(x).length!==32||decUrl(kem).length!==1184||decUrl(approval).length!==32)throw new Error("invalid_device_link_public_keys");
   const {data,error}=await db.rpc("rim_e2e_relay_begin_device_link",{p_user_id:actor,p_address:address,p_x25519_public_key:x,p_kem_public_key:kem,p_device_link_approval_public_key:approval});
   if(error)throw new Error(error.message||"device_link_begin_failed");
   return json({result:{deviceId:Number(data.device_id),expiresAt:Number(data.expires_at)}});
  }
  if(["request","status"].includes(action)){
   const address=str(body.address,"address",32);if(decUrl(address).length!==16)throw new Error("invalid_address");
   const {data,error}=await db.rpc("rim_e2e_relay_get_device_link_request",{p_user_id:actor,p_address:address});
   if(error)throw new Error(error.message||"device_link_request_not_found");
   const row=obj(data);
   if(action==="request")return json({result:{deviceId:Number(row.device_id),address:String(row.address),x25519PublicKey:String(row.x25519_public_key),kemPublicKey:String(row.kem_public_key),deviceLinkApprovalPublicKey:String(row.device_link_approval_public_key),expiresAt:Number(row.expires_at),state:String(row.state)}});
   return json({result:{deviceId:Number(row.device_id),state:String(row.state),envelope:row.envelope?String(row.envelope):null,expiresAt:Number(row.expires_at)}});
  }
  if(action==="approve"){
   const address=str(body.address,"address",32),envelope=str(body.envelope,"envelope",400000),token=str(body.linkToken,"link_token",256),signature=str(body.signature,"signature",128);if(decUrl(address).length!==16)throw new Error("invalid_address");
   const {data:rd,error:re}=await db.rpc("rim_e2e_relay_get_device_link_request",{p_user_id:actor,p_address:address});if(re)throw new Error(re.message||"device_link_request_not_found");
   const request=obj(rd);if(String(request.state)!=="pending")throw new Error("device_link_request_expired");
   const {data:primary,error:primaryError}=await db.from("rim_e2e_relay_devices").select("device_link_approval_public_key").eq("user_id",actor).eq("device_id",1).eq("status","active").eq("enabled",true).eq("registered",true).maybeSingle();
   if(primaryError||!primary?.device_link_approval_public_key)throw new Error("primary_device_approval_key_required");
   const primaryPub=decUrl(str(primary.device_link_approval_public_key,"primary_device_approval_public_key",64));
   const newDeviceApprovalKey=decUrl(str(request.device_link_approval_public_key,"device_link_approval_public_key",64));
   if(primaryPub.length!==32||newDeviceApprovalKey.length!==32)throw new Error("invalid_device_link_approval_key");
   const expires=Number(request.expires_at),envHash=await hash(envelope);
   const challenge=encoder.encode(["RIM-E2E-DEVICE-LINK-APPROVAL-V2",actor,address,String(Number(request.device_id)),String(expires),token,envHash,String(request.device_link_approval_public_key)].join("\n"));
   const key=await crypto.subtle.importKey("raw",primaryPub,{name:"Ed25519"},false,["verify"]);
   if(!await crypto.subtle.verify({name:"Ed25519"},key,decUrl(signature),challenge))return json({error:"device_link_primary_signature_invalid"},403);
   const {data,error}=await db.rpc("rim_e2e_relay_approve_device_link",{p_user_id:actor,p_address:address,p_envelope:envelope,p_link_token_hash:await hash(token),p_approval_signature:signature,p_approval_device_id:1,p_approval_device_public_key:String(primary.device_link_approval_public_key)});
   if(error)throw new Error(error.message||"device_link_approval_failed");
   return json({result:{approved:true,deviceId:Number(data.device_id)}});
  }
  if(action==="register"){
   const device=obj(body.device),deviceId=Number(body.deviceId),token=str(body.linkToken,"link_token",256),address=str(body.address,"address",32),proof=str(body.newDeviceProof,"new_device_proof",128);if(decUrl(address).length!==16)throw new Error("invalid_address");
   if(!Number.isInteger(deviceId)||deviceId<2||deviceId>5||Number(device.deviceId)!==deviceId)throw new Error("invalid_device_id");
   const {data:rd,error:re}=await db.rpc("rim_e2e_relay_get_device_link_request",{p_user_id:actor,p_address:address});
   if(re)throw new Error(re.message||"device_link_request_not_found");
   const request=obj(rd),state=String(request.state),expires=Number(request.expires_at);
   if(Number(request.device_id)!==deviceId||!["approved","redeemed"].includes(state))throw new Error("secondary_device_requires_link_approval");
   if(state==="approved"&&(!Number.isFinite(expires)||expires<=Date.now()))throw new Error("device_link_request_expired");
   const envelope=str(request.envelope,"envelope",400000),publicKeyText=str(request.device_link_approval_public_key,"device_link_approval_public_key",64);
   const publicKey=decUrl(publicKeyText),signature=decUrl(proof);
   if(publicKey.length!==32||signature.length!==64)throw new Error("invalid_device_link_redeem_proof");
   const challenge=await redeemChallenge(actor,address,deviceId,expires,token,envelope,publicKeyText);
   const key=await crypto.subtle.importKey("raw",publicKey,{name:"Ed25519"},false,["verify"]);
   if(!await crypto.subtle.verify({name:"Ed25519"},key,signature,challenge))return json({error:"device_link_redeem_signature_invalid"},403);
   const {data,error}=await db.rpc("rim_e2e_relay_register_linked_device",{p_user_id:actor,p_requested_device_id:deviceId,p_device_type:String(device.deviceType||"web"),p_encrypted_device_name:typeof device.encryptedDeviceName==="string"?device.encryptedDeviceName:null,p_link_token_hash:await hash(token),p_new_device_approval_public_key:publicKeyText});
   if(error)throw new Error(error.message||"linked_device_registration_failed");
   return json({result:Number(data)});
  }
  return json({error:"unsupported_action"},400);
 }catch(error){const m=error instanceof Error?error.message:"device_link_failed";console.error("rim-e2e-device-link",m);return json({error:m},status(m));}
});
