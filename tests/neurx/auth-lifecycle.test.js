'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto'),http=require('node:http'),net=require('node:net');
const {spawn}=require('node:child_process');
(async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'wise-neurx-auth-')),file=path.join(dir,'keys');
 const tenant='00000000-0000-0000-0000-000000000001',key=Buffer.alloc(32,9).toString('base64url');
 const entry={id:'analyst',sha256:crypto.createHash('sha256').update(key).digest('hex'),tenant_id:tenant,role:'analyst',expires_at:'2099-01-01T00:00:00Z'};
 function keys(list){const tmp=file+'.new';fs.writeFileSync(tmp,JSON.stringify({keys:list}),{mode:0o600});fs.renameSync(tmp,file)}
 const listener=net.createServer();await new Promise(r=>listener.listen(0,'127.0.0.1',r));const port=listener.address().port;await new Promise(r=>listener.close(r));
 keys([entry]);const child=spawn(process.execPath,[path.resolve(__dirname,'../../adapters/http/server.js')],{env:{...process.env,PORT:String(port),WISE_AUTH_MODE:'api_key',WISE_API_KEYS_FILE:file,WISE_TENANT_ID:tenant,NEURX_BACKEND:'native',NEURX_MODEL:'test-model',NEURX_BASE_URL:'http://127.0.0.1:1',NEURX_API_KEY:'private-credential-for-log-test'},stdio:['ignore','ignore','pipe']});
 let log='';const listeners=[];child.stderr.on('data',chunk=>{log+=chunk;for(const f of [...listeners])f()});
 function waitFor(pred){return new Promise((resolve,reject)=>{const t=setTimeout(()=>reject(Error('authorization barrier timeout')),5000);const f=()=>{if(pred()){clearTimeout(t);listeners.splice(listeners.indexOf(f),1);resolve()}};listeners.push(f);f()})}
 try {
  await new Promise((resolve,reject)=>{let n=0;const tick=()=>{const c=net.connect(port,'127.0.0.1');c.on('connect',()=>{c.destroy();resolve()});c.on('error',()=>++n>100?reject(Error('not ready')):setTimeout(tick,10))};tick()});
  for(const route of ['/api/v1/neurx/completions','/api/v1/neurx/analyze']){
   keys([entry]);const count=(log.match(/\"result\":\"authorized\"/g)||[]).length;const body=JSON.stringify({messages:[{role:'user',content:'hello'}],question:'test'});
   const status=await new Promise((resolve,reject)=>{const req=http.request({host:'127.0.0.1',port,path:route,method:'POST',headers:{authorization:'Bearer '+key,expect:'100-continue','content-length':Buffer.byteLength(body)}},res=>{res.resume();res.on('end',()=>resolve(res.statusCode))});req.on('error',reject);req.on('continue',async()=>{try{await waitFor(()=>(log.match(/\"result\":\"authorized\"/g)||[]).length>count);keys([]);req.end(body)}catch(e){req.destroy(e)}});req.flushHeaders()});
   assert.equal(status,401,route+' must reject a revoked request before inference');console.log(route+' revocation before inference: PASS');
  }
  keys([entry]);
  const failure=await fetch(`http://127.0.0.1:${port}/api/v1/neurx/completions`,{method:'POST',headers:{authorization:'Bearer '+key},body:JSON.stringify({messages:[{role:'user',content:'hello'}]})});
  assert.equal(failure.status,502);await failure.text();
  assert.ok(!log.includes('priv')&&!log.includes('private-credential-for-log-test'),'inference errors must not log any credential prefix');
  console.log('NeurX credential log redaction: PASS');
 }finally{child.kill('SIGTERM');fs.rmSync(dir,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1});
