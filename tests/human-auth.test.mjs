import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {generateKeyPair,exportJWK,SignJWT} from '../adapters/http/node_modules/jose/dist/webapi/index.js';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const {createHumanVerifier}=require('../adapters/http/human_auth.js');
const tenant='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',wise='bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',oid='cccccccc-cccc-cccc-cccc-cccccccccccc',user='dddddddd-dddd-dddd-dddd-dddddddddddd',client='eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee',aud='ffffffff-ffff-ffff-ffff-ffffffffffff';
const issuer=`https://login.microsoftonline.com/${tenant}/v2.0`,jwks=`https://login.microsoftonline.com/${tenant}/discovery/v2.0/keys`,now=Math.floor(Date.now()/1000);
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'wise-human-auth-')),file=path.join(dir,'map.json');
const entry={issuer_tenant_id:tenant,oid,subject:'subject-123',wise_tenant_id:wise,user_id:user,active:true,approval_role:'approver',permissions:['decision.approve']};
function mapping(users){fs.writeFileSync(file,JSON.stringify({users}),{mode:0o600});fs.chmodSync(file,0o600)}
const kp=await generateKeyPair('RS256',{extractable:true}),second=await generateKeyPair('RS256',{extractable:true}),rogue=await generateKeyPair('RS256',{extractable:true});
async function jwk(k,kid){return {...await exportJWK(k.publicKey),kid,alg:'RS256',use:'sig'}}
let current=[await jwk(kp,'key-1')],available=true,metadataIssuer=issuer,metadataKeys=jwks;
const fetchJSON=async url=>{if(!available)throw Error('unavailable');if(url===issuer+'/.well-known/openid-configuration')return {issuer:metadataIssuer,jwks_uri:metadataKeys};if(url===jwks)return {keys:current};throw Error('unexpected URL')};
let account={userId:user,tenant:wise,active:true,approvalRole:'approver'},accountUnavailable=false;
const resolveActiveUser=async context=>{assert.equal(context.userId,user);assert.equal(context.tenant,wise);if(accountUnavailable)throw Error('unavailable');return account};
const config={tenantId:tenant,issuer,apiClientId:aud,audience:aud,allowedClients:[client],scopeUri:`api://${aud}/Decisions.Approve`,jwksUri:jwks,wiseTenant:wise,mappingPath:file,approvalRole:'approver',humanApprovalEnabled:false,humanRejectionEnabled:false};
const verify=createHumanVerifier({...config,fetchJSON,resolveActiveUser});
const claims={iss:issuer,aud,tid:tenant,oid,sub:'subject-123',azp:client,scp:'Decisions.Approve',ver:'2.0',iat:now,nbf:now-1,exp:now+600};
async function token(overrides={},key=kp,kid='key-1'){return new SignJWT({...claims,...overrides}).setProtectedHeader({alg:'RS256',kid,typ:'JWT'}).sign(key.privateKey)}
async function rejected(name,t){assert.equal(await verify(t),null,name);console.log(name+': PASS')}
try{
 mapping([entry]);const good=await token();const actual=await verify(good);assert.equal(actual.userId,user);assert.equal(actual.tenant,wise);assert.equal(actual.issuer,issuer);assert.equal(actual.subject,'subject-123');console.log('valid delegated access token and mapping: PASS');
 const wrongAlg=await new SignJWT(claims).setProtectedHeader({alg:'HS256',kid:'key-1'}).sign(new Uint8Array(32));await rejected('disallowed signing algorithm',wrongAlg);
 const noKid=await new SignJWT(claims).setProtectedHeader({alg:'RS256',typ:'JWT'}).sign(kp.privateKey);await rejected('missing signing key identifier',noKid);
 await rejected('missing token','');await rejected('malformed compact token','a.b.c');assert.equal(await createHumanVerifier({})(good),null,'missing configuration fails closed');console.log('missing configuration: PASS');await rejected('invalid signature',await token({},rogue));await rejected('wrong issuer',await token({iss:'https://example.invalid'}));await rejected('wrong audience',await token({aud:client}));await rejected('expired token',await token({exp:now-1}));await rejected('future not-before',await token({nbf:now+100}));await rejected('invalid tenant',await token({tid:wise}));await rejected('unknown subject',await token({sub:'unknown'}));await rejected('unknown oid',await token({oid:user}));await rejected('unauthorized application',await token({azp:user}));await rejected('missing delegated permission',await token({scp:'openid'}));await rejected('app-only token',await token({idtyp:'app'}));await rejected('ID-token shape',await token({scp:undefined,nonce:'test'}));
 mapping([{...entry,permissions:[]}]);await rejected('unauthorized role',good);mapping([{...entry,wise_tenant_id:tenant}]);await rejected('cross-tenant mapping',good);
 mapping([{...entry,active:false}]);await rejected('inactive external mapping',good);mapping([{...entry,approval_role:'reader'}]);await rejected('mapping approval role revoked',good);mapping([]);await rejected('mapping revoked',good);mapping([entry]);
 account={...account,active:false};await rejected('disabled WISE account',good);account={...account,active:true,approvalRole:'reader'};await rejected('WISE approval role revoked',good);account={...account,approvalRole:'approver',tenant};await rejected('WISE account tenant mismatch',good);account={...account,tenant:wise,userId:oid};await rejected('WISE account identity mismatch',good);account=null;await rejected('unknown WISE account',good);account={userId:user,tenant:wise,active:true,approvalRole:'approver'};accountUnavailable=true;await rejected('WISE account lookup unavailable',good);accountUnavailable=false;
 const noResolver=createHumanVerifier({...config,fetchJSON});assert.equal(await noResolver(good),null,'missing active-account source must fail closed');console.log('missing WISE account source: PASS');
 metadataIssuer='https://example.invalid';await rejected('discovery issuer mismatch',good);metadataIssuer=issuer;metadataKeys='https://example.invalid/keys';await rejected('untrusted discovery key URL',good);metadataKeys=jwks;
 mapping([entry,entry]);await rejected('ambiguous identity mapping',good);mapping([entry]);
 current=[await jwk(second,'key-2')];assert.ok(await verify(await token({},second,'key-2')),'rotated key accepted');await rejected('removed signing key',good);available=false;await rejected('identity provider unavailable',await token({},second,'key-2'));available=true;fs.chmodSync(file,0o644);await rejected('unsafe mapping permissions',await token({},second,'key-2'));
 mapping([entry]);current=[await jwk(kp,'key-1')];let entered,release;const waiting=new Promise(r=>entered=r),gate=new Promise(r=>release=r);
 const delayed=createHumanVerifier({...config,fetchJSON,resolveActiveUser:async()=>{entered();await gate;return {userId:user,tenant:wise,active:true,approvalRole:'approver'}}});
 const pending=delayed(good);await waiting;mapping([]);release();assert.equal(await pending,null,'mapping revoked during account lookup must fail');console.log('mapping revoked during lookup: PASS');mapping([entry]);
 const wrongAudience=createHumanVerifier({...config,audience:client,fetchJSON,resolveActiveUser});assert.equal(await wrongAudience(good),null,'audience and API application must agree');
 const wrongScope=createHumanVerifier({...config,scopeUri:`api://${aud}/Other`,fetchJSON,resolveActiveUser});assert.equal(await wrongScope(good),null,'delegated scope must match the configured API');
 const inheritedVerifier=createHumanVerifier(Object.create({...config,fetchJSON,resolveActiveUser}));assert.equal(await inheritedVerifier(good),null,'inherited verifier configuration must fail closed');
 const getterOptions=Object.defineProperty({...config,fetchJSON,resolveActiveUser},'audience',{get(){throw Error('untrusted accessor')},enumerable:true});assert.equal(await createHumanVerifier(getterOptions)(good),null,'unsafe verifier configuration must fail closed');
 console.log('verifier enforces complete readiness configuration: PASS');
 const originalNow=Date.now;try{const expiresDuringLookup=createHumanVerifier({...config,fetchJSON,resolveActiveUser:async()=>{Date.now=()=>((now+1000)*1000);return {userId:user,tenant:wise,active:true,approvalRole:'approver'}}});assert.equal(await expiresDuringLookup(good),null,'token expiring during lookup must fail');console.log('token expiry during account lookup: PASS')}finally{Date.now=originalNow}

 console.log('human verifier synthetic security cases: PASS');
}finally{fs.rmSync(dir,{recursive:true,force:true})}
