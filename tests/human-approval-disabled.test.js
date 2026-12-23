'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto'),net=require('node:net'),{spawn}=require('node:child_process');
(async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'wise-human-disabled-')),file=path.join(dir,'keys'),tenant='00000000-0000-0000-0000-000000000001',key=Buffer.alloc(32,13).toString('base64url');
 fs.writeFileSync(file,JSON.stringify({keys:[{id:'service',sha256:crypto.createHash('sha256').update(key).digest('hex'),tenant_id:tenant,role:'analyst',expires_at:'2099-01-01T00:00:00Z'}]}),{mode:0o600});const s=net.createServer();await new Promise(r=>s.listen(0,'127.0.0.1',r));const port=s.address().port;await new Promise(r=>s.close(r));
 let devChild;const child=spawn(process.execPath,[path.resolve(__dirname,'../adapters/http/server.js')],{env:{...process.env,PORT:String(port),WISE_AUTH_MODE:'api_key',WISE_API_KEYS_FILE:file,WISE_TENANT_ID:tenant,HUMAN_APPROVAL_ENABLED:'true',HUMAN_REJECTION_ENABLED:'true'},stdio:'ignore'});
 try{
  await new Promise((resolve,reject)=>{let n=0;function tick(){const c=net.connect(port,'127.0.0.1');c.on('connect',()=>{c.destroy();resolve()});c.on('error',()=>++n>100?reject(Error('server unavailable')):setTimeout(tick,10))}tick()});
  for(const method of ['decisions.approve','decisions.reject']){
   const body=JSON.stringify({id:'test',method,params:{decision_id:'11111111-1111-1111-1111-111111111111',actor_id:'forged',tenant_id:tenant,reason:'test'}});
   for(const [credential,status] of [[null,401],['not.a.token',401],[key,403]]){const r=await fetch(`http://127.0.0.1:${port}/api/v1/rpc`,{method:'POST',headers:credential?{authorization:'Bearer '+credential}:{},body});assert.equal(r.status,status,method)}
  }
  for(const action of ['approve','reject']){
   for(const [credential,status] of [[null,401],['not.a.token',401],[key,503]]){const r=await fetch(`http://127.0.0.1:${port}/api/v1/decisions/${action}`,{method:'POST',headers:credential?{authorization:'Bearer '+credential}:{},body:JSON.stringify({actor_id:'forged',tenant_id:tenant,role:'approver'})});assert.equal(r.status,status,action)}
  }
  const devSocket=net.createServer();await new Promise(r=>devSocket.listen(0,'127.0.0.1',r));const devPort=devSocket.address().port;await new Promise(r=>devSocket.close(r));
  devChild=spawn(process.execPath,[path.resolve(__dirname,'../adapters/http/server.js')],{env:{...process.env,PORT:String(devPort),WISE_AUTH_MODE:'development',HUMAN_APPROVAL_ENABLED:'true',HUMAN_REJECTION_ENABLED:'true'},stdio:'ignore'});
  await new Promise((resolve,reject)=>{let n=0;function tick(){const c=net.connect(devPort,'127.0.0.1');c.on('connect',()=>{c.destroy();resolve()});c.on('error',()=>++n>100?reject(Error('development server unavailable')):setTimeout(tick,10))}tick()});
  for(const action of ['approve','reject']){const r=await fetch(`http://127.0.0.1:${devPort}/api/v1/decisions/${action}`,{method:'POST',body:'{}'});assert.equal(r.status,503,'development mode must not enable reviews')}
  console.log('human approval/rejection remain disabled: PASS (14 cases)');
 }finally{child.kill('SIGTERM');if(devChild)devChild.kill('SIGTERM');fs.rmSync(dir,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1});
