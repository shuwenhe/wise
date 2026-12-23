'use strict';
// Isolated verifier: no approval route consumes this until the entire human-approval
// boundary is configured, reviewed and tested. Service API keys are never human IDs.
const fs=require('node:fs');
const {parseHumanConfig}=require('./human_config');
const UUID=/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
const SUBJECT=/^[A-Za-z0-9._~-]{1,255}$/;
async function readJSON(url) {
 const response=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(3000),headers:{accept:'application/json'}});
 if(!response.ok || !response.body)throw Error('identity provider unavailable');
 let size=0;const chunks=[];
 for await(const chunk of response.body){size+=chunk.length;if(size>65536)throw Error('identity provider response too large');chunks.push(chunk)}
 return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}
function readMappings(file){
 const fd=fs.openSync(file,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW);
 try{
  const st=fs.fstatSync(fd);if(!st.isFile()||st.uid!==process.getuid()||(st.mode&0o077)!==0||st.size>65536)throw Error('unsafe mapping');
  const buffer=Buffer.alloc(65537);const n=fs.readSync(fd,buffer,0,buffer.length,0);if(n>65536)throw Error('mapping too large');
  const obj=JSON.parse(buffer.subarray(0,n).toString('utf8'));if(!obj||!Array.isArray(obj.users)||obj.users.length>1000)throw Error('invalid mapping');
  const seen=new Set();
  for(const item of obj.users){
   if(!item||!UUID.test(item.issuer_tenant_id)||!UUID.test(item.oid)||!UUID.test(item.wise_tenant_id)||!UUID.test(item.user_id)||typeof item.subject!=='string'||!SUBJECT.test(item.subject)||typeof item.active!=='boolean'||!['approver','reader'].includes(item.approval_role)||!Array.isArray(item.permissions)||item.permissions.some(p=>p!=='decision.approve'))throw Error('invalid mapping');
   const key=item.issuer_tenant_id+'|'+item.oid+'|'+item.subject;if(seen.has(key))throw Error('ambiguous mapping');seen.add(key);
  }
  return obj.users;
 }finally{fs.closeSync(fd)}
}
function createHumanVerifier(options={}){
 try{return buildHumanVerifier(options)}catch{return async()=>null}
}
function buildHumanVerifier(options){
 if(!options||typeof options!=='object'||Array.isArray(options)||![Object.prototype,null].includes(Object.getPrototypeOf(options)))return async()=>null;
 const names=['tenantId','issuer','apiClientId','audience','allowedClients','scopeUri','jwksUri','wiseTenant','mappingPath','approvalRole','humanApprovalEnabled','humanRejectionEnabled'];
 const allowed=new Set([...names,'fetchJSON','resolveActiveUser']);
 if(Reflect.ownKeys(options).some(name=>typeof name!=='string'||!allowed.has(name)))return async()=>null;
 const descriptors=Object.getOwnPropertyDescriptors(options);
 if(Object.values(descriptors).some(d=>!Object.hasOwn(d,'value')))return async()=>null;
 const candidate=Object.fromEntries(names.map(name=>[name,descriptors[name]?.value]));
 const config=parseHumanConfig(candidate),resolveActiveUser=descriptors.resolveActiveUser?.value;
 if(!config||typeof resolveActiveUser!=='function')return async()=>null;
 const {tenantId,audience,allowedClients,requiredScope,wiseTenant,mappingPath}=config;
 // Take an immutable snapshot: later callers cannot change the trust policy.
 const clients=new Set(allowedClients),issuer=`https://login.microsoftonline.com/${tenantId}/v2.0`;
 const discovery=issuer+'/.well-known/openid-configuration',keysUrl=`https://login.microsoftonline.com/${tenantId}/discovery/v2.0/keys`;
 const get=typeof descriptors.fetchJSON?.value==='function'?descriptors.fetchJSON.value:readJSON;
 return async function verify(token){
  if(typeof token!=='string'||token.length>16384||!/^[-A-Za-z0-9_]+\.[-A-Za-z0-9_]+\.[-A-Za-z0-9_]+$/.test(token))return null;
  try{
   const metadata=await get(discovery);if(!metadata||metadata.issuer!==issuer||metadata.jwks_uri!==keysUrl)return null;
   const jwks=await get(keysUrl);if(!jwks||!Array.isArray(jwks.keys)||jwks.keys.length<1||jwks.keys.length>64)return null;
   const safeKeys=jwks.keys.filter(k=>k&&k.kty==='RSA'&&(!k.issuer||k.issuer===issuer||k.issuer==='https://login.microsoftonline.com/{tenantid}/v2.0'));
   if(!safeKeys.length)return null;
   const {createLocalJWKSet,jwtVerify}=await import('jose');
   const {payload,protectedHeader}=await jwtVerify(token,createLocalJWKSet({keys:safeKeys}),{issuer,audience,algorithms:['RS256'],requiredClaims:['iss','aud','exp','nbf','iat','sub']});
   if(typeof protectedHeader.kid!=='string'||protectedHeader.kid.length<1||protectedHeader.kid.length>256)return null;
   if(payload.aud!==audience||payload.tid!==tenantId||payload.ver!=='2.0'||payload.idtyp==='app'||typeof payload.oid!=='string'||!UUID.test(payload.oid)||typeof payload.sub!=='string'||!SUBJECT.test(payload.sub)||typeof payload.azp!=='string'||!clients.has(payload.azp)||typeof payload.scp!=='string'||!payload.scp.split(/ +/).includes(requiredScope))return null;
   const users=readMappings(mappingPath);const user=users.find(u=>u.issuer_tenant_id===tenantId&&u.oid===payload.oid&&u.subject===payload.sub&&u.wise_tenant_id===wiseTenant);
   if(!user||user.active!==true||user.approval_role!=='approver'||!user.permissions.includes('decision.approve'))return null;
   const context=Object.freeze({userId:user.user_id,tenant:wiseTenant,issuer,oid:payload.oid,subject:payload.sub});
   let timer;const deadline=new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('account lookup timeout')),3000);timer.unref()});
   let account;try{account=await Promise.race([Promise.resolve().then(()=>resolveActiveUser(context)),deadline])}finally{clearTimeout(timer)}
   if(!account||account.userId!==user.user_id||account.tenant!==wiseTenant||account.active!==true||account.approvalRole!=='approver')return null;
   const latest=readMappings(mappingPath).find(u=>u.issuer_tenant_id===tenantId&&u.oid===payload.oid&&u.subject===payload.sub&&u.wise_tenant_id===wiseTenant);
   if(!latest||latest.user_id!==user.user_id||latest.active!==true||latest.approval_role!=='approver'||!latest.permissions.includes('decision.approve')||payload.exp<=Date.now()/1000)return null;
   return Object.freeze({userId:user.user_id,tenant:wiseTenant,issuer,subject:payload.sub,oid:payload.oid,clientId:payload.azp,permission:'decision.approve',expiresAt:payload.exp});
  }catch{return null}
 };
}
module.exports={createHumanVerifier};
