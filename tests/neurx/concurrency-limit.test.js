'use strict';
const assert=require('node:assert/strict'),http=require('node:http'),net=require('node:net'),path=require('node:path'),fs=require('node:fs'),os=require('node:os'),crypto=require('node:crypto'),{spawn}=require('node:child_process');
(async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'wise-neurx-limit-')),file=path.join(dir,'keys');const tenant='00000000-0000-0000-0000-000000000001',key=Buffer.alloc(32,7).toString('base64url');
 fs.writeFileSync(file,JSON.stringify({keys:[{id:'limit-test',sha256:crypto.createHash('sha256').update(key).digest('hex'),tenant_id:tenant,role:'analyst',expires_at:'2099-01-01T00:00:00Z'}]}),{mode:0o600});
 let release,seen,upstream=0;const fake=http.createServer((req,res)=>{req.resume();req.on('end',()=>{upstream++;const reply=()=>res.writeHead(200,{'content-type':'application/json'}).end(JSON.stringify({model:'fake',choices:[{message:{content:'ok'}}]}));if(upstream===1){release=reply;seen()}else reply()})});await new Promise(r=>fake.listen(0,'127.0.0.1',r));
 const s=net.createServer();await new Promise(r=>s.listen(0,'127.0.0.1',r));const port=s.address().port;await new Promise(r=>s.close(r));
 const child=spawn(process.execPath,[path.resolve(__dirname,'../../adapters/http/server.js')],{env:{...process.env,PORT:String(port),WISE_AUTH_MODE:'api_key',WISE_API_KEYS_FILE:file,WISE_TENANT_ID:tenant,WISE_NEURX_MAX_CONCURRENCY:'1',NEURX_BACKEND:'native',NEURX_BASE_URL:`http://127.0.0.1:${fake.address().port}`,NEURX_API_KEY:'fake-test-only',NEURX_MODEL:'fake'},stdio:'ignore'});
 const body=JSON.stringify({question:'hello',messages:[{role:'user',content:'hello'}]});
 function partial(route){let req,readyResolve;const ready=new Promise(r=>readyResolve=r);const result=new Promise((resolve,reject)=>{req=http.request({host:'127.0.0.1',port,path:route,method:'POST',headers:{authorization:'Bearer '+key,expect:'100-continue','content-length':Buffer.byteLength(body)}},res=>{res.resume();res.on('end',()=>resolve(res.statusCode))});req.on('error',reject);req.on('continue',readyResolve);req.flushHeaders()});return {ready,result,send:()=>req.end(body)}}
 try{
  await new Promise((resolve,reject)=>{let n=0;function tick(){let c=net.connect(port,'127.0.0.1');c.on('connect',()=>{c.destroy();resolve()});c.on('error',()=>++n>100?reject(Error('not ready')):setTimeout(tick,10))}tick()});
  for(const route of ['/api/v1/neurx/completions','/api/v1/neurx/analyze']){
   upstream=0;const started=new Promise(r=>seen=r);const a=partial('/api/v1/neurx/completions'),b=partial(route);await Promise.all([a.ready,b.ready]);a.send();await started;b.send();const status=await b.result;release();await a.result;
   assert.equal(status,429,route+' must honor inference limit');assert.equal(upstream,1);console.log(route+' partial-body concurrency limit: PASS');
  }
 }finally{child.kill('SIGTERM');fake.close();fs.rmSync(dir,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1});
