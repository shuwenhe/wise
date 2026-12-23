'use strict';
const fs = require('node:fs');
const crypto = require('node:crypto');
const credentials = new WeakMap();
const readMethods = new Set(['health.check','finance.revenue','finance.cost','finance.gross_profit','finance.gross_margin','finance.net_profit','finance.cash_flow','finance.receivables','analytics.kpi','analytics.compare_periods','analytics.trends','decisions.history']);
function audit(result, actor, tenant, method) {
  try {
    if (process.stderr.destroyed || process.stderr.writableLength >= 65536) return false;
    return process.stderr.write(JSON.stringify({event:'wise.auth',time:new Date().toISOString(),result,actor:actor||null,tenant:tenant||null,method:method||null})+'\n');
  } catch { return false; }
}
function loadKeys(file) {
  const fd=fs.openSync(file,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW);
  try {
    const st=fs.fstatSync(fd);
    if (!st.isFile() || (st.mode & 0o077)!==0 || st.uid!==process.getuid() || st.size>32768) throw Error('unsafe credential file');
    const buffer=Buffer.alloc(32769); const n=fs.readSync(fd,buffer,0,buffer.length,0);
    if(n>32768) throw Error('credential file too large');
    const parsed=JSON.parse(buffer.subarray(0,n).toString('utf8'));
    if(!parsed || !Array.isArray(parsed.keys) || parsed.keys.length===0 || parsed.keys.length>64) throw Error('invalid credential file');
    const hashes=new Set();
    for(const k of parsed.keys) {
      if(!k || !/^[A-Za-z0-9_-]{1,64}$/.test(k.id) || !/^[0-9a-f]{64}$/.test(k.sha256) || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(k.tenant_id) || !['reader','analyst'].includes(k.role) || typeof k.expires_at!=='string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(k.expires_at)) throw Error('invalid credential entry');
      const n=Date.parse(k.expires_at); if(!Number.isFinite(n) || new Date(n).toISOString().replace('.000Z','Z')!==k.expires_at || hashes.has(k.sha256)) throw Error('invalid credential entry');
      hashes.add(k.sha256);
    }
    return parsed.keys;
  } finally { fs.closeSync(fd); }
}
function authenticate(req) {
  const mode=process.env.WISE_AUTH_MODE || 'api_key';
  if(mode==='development') return {development:true};
  const headers=req.headersDistinct?.authorization || [];
  const header=headers.length===1 ? headers[0] : '';
  const match=/^Bearer ([A-Za-z0-9_-]{43})$/.exec(header);
  if(mode!=='api_key'||!match) { audit('authentication_failed'); return null; }
  try {
    const token=match[1];
    if(Buffer.from(token,'base64url').length!==32 || Buffer.from(token,'base64url').toString('base64url')!==token) throw Error('invalid token');
    const digest=crypto.createHash('sha256').update(token,'utf8').digest();
    const keys=loadKeys(process.env.WISE_API_KEYS_FILE || ''); let found=null;
    for(const k of keys) { const equal=crypto.timingSafeEqual(digest,Buffer.from(k.sha256,'hex')); if(equal) found=k; }
    if(!found || Date.parse(found.expires_at)<=Date.now()) { audit('authentication_failed'); return null; }
    const identity=Object.freeze({id:found.id,role:found.role,tenant:found.tenant_id});
    credentials.set(identity,digest);
    return identity;
  } catch { audit('authentication_failed'); return null; }
}
function authorize(identity,method) {
  if(identity.development) return true;
  const tenant=process.env.WISE_TENANT_ID||'';
  if(identity.tenant!==tenant) { audit('tenant_denied',identity.id); return false; }
  const permitted=readMethods.has(method) || (identity.role==='analyst' && method==='decisions.analyze');
  const logged=audit(permitted?'authorized':'authorization_denied',identity.id,tenant,permitted?method:null);
  return permitted && logged;
}
function reauthorize(identity,method) {
  if (identity && identity.development) return process.env.WISE_AUTH_MODE === 'development';
  if (!identity || (process.env.WISE_AUTH_MODE || 'api_key') !== 'api_key') return false;
  const digest=credentials.get(identity);
  if (!digest) return false;
  try {
    const keys=loadKeys(process.env.WISE_API_KEYS_FILE || '');
    let found=null;
    for (const key of keys) if (crypto.timingSafeEqual(digest,Buffer.from(key.sha256,'hex'))) found=key;
    if (!found || Date.parse(found.expires_at)<=Date.now() || found.id!==identity.id || found.role!==identity.role || found.tenant_id!==identity.tenant) return false;
    return authorize(identity,method);
  } catch { return false; }
}
module.exports={authenticate,authorize,reauthorize};
