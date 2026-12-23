'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto'),net=require('node:net');
const {spawn}=require('node:child_process');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'wise-auth-stress-'));
const file=path.join(dir,'keys'),clock=path.join(dir,'clock');
const tenants=['00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002'];
const tokens=[1,2,3,4,5].map(n=>Buffer.alloc(32,n).toString('base64url'));
const rec=(token,tenant,id,expires_at='2030-01-01T00:00:00Z')=>({id,tenant_id:tenant,role:'reader',expires_at,sha256:crypto.createHash('sha256').update(token).digest('hex')});
function keys(items){let tmp=file+'.next';fs.writeFileSync(tmp,JSON.stringify({keys:items}),{mode:0o600});fs.renameSync(tmp,file)}
function setClock(t){fs.writeFileSync(clock,String(Date.parse(t)))}
async function port(){let s=net.createServer();await new Promise(r=>s.listen(0,'127.0.0.1',r));let p=s.address().port;await new Promise(r=>s.close(r));return p}
async function worker(tenant){
 const p=await port();let log='',listeners=[];
 const proc=spawn(process.execPath,[path.resolve(__dirname,'../adapters/http/server.js')],{env:{...process.env,PORT:String(p),WISE_AUTH_MODE:'api_key',WISE_API_KEYS_FILE:file,WISE_TENANT_ID:tenant,WISE_MAX_QUEUE:'1024',WISE_TIMEOUT_MS:'30000',WISE_BINARY:path.resolve(__dirname,'fixtures/auth-barrier-worker.js'),WISE_TEST_CLOCK_FILE:clock,NODE_OPTIONS:`--require=${path.resolve(__dirname,'fixtures/auth-clock.js')}`},stdio:['ignore','ignore','pipe']});
 proc.stderr.on('data',chunk=>{log+=chunk;for(const f of [...listeners])f()});
 function barrier(predicate){return new Promise((resolve,reject)=>{let timer=setTimeout(()=>{listeners=listeners.filter(x=>x!==check);reject(Error('barrier timed out'))},20000);function check(){if(predicate()){clearTimeout(timer);listeners=listeners.filter(x=>x!==check);resolve()}}listeners.push(check);check()})}
 await new Promise((resolve,reject)=>{let n=0;function tick(){let s=net.connect(p,'127.0.0.1');s.on('connect',()=>{s.destroy();resolve()});s.on('error',()=>++n>100?reject(Error('startup failed')):setTimeout(tick,10))}tick()});
 return {proc,barrier,log:()=>log,request:(key,id,signal)=>fetch(`http://127.0.0.1:${p}/api/v1/rpc`,{method:'POST',headers:{authorization:'Bearer '+key},body:JSON.stringify({id,method:'health.check',params:{}}),signal}),child:()=>Number(fs.readFileSync(`/proc/${proc.pid}/task/${proc.pid}/children`,'utf8').trim().split(/\s+/)[0])};
}
(async()=>{
 const perTenant=500,cancelPerTenant=50,workers=[];let rejected=0,cancelled=0,executed=0,unexpected=0,violations=0,tenantViolations=0;
 setClock('2028-01-01T00:00:00Z');keys([rec(tokens[0],tenants[0],'old-a'),rec(tokens[1],tenants[1],'old-b')]);
 try{
  workers.push(await worker(tenants[0]),await worker(tenants[1]));
  assert.equal((await workers[0].request(tokens[1],'wrong-tenant-a')).status,403);
  assert.equal((await workers[1].request(tokens[0],'wrong-tenant-b')).status,403);
  const held=workers.map((w,i)=>w.request(tokens[i],'hold-'+i));await Promise.all(workers.map(w=>w.barrier(()=>w.log().includes('WORKER_HELD'))));
  const counts=workers.map(w=>(w.log().match(/"result":"authorized"/g)||[]).length);
  const controllers=workers.map(()=>Array.from({length:perTenant},()=>new AbortController()));
  const pending=workers.map((w,i)=>controllers[i].map((c,j)=>w.request(tokens[i],`queued-${i}-${j}`,c.signal).then(r=>({status:r.status})).catch(e=>({error:e.name}))));
  await Promise.all(workers.map((w,i)=>w.barrier(()=>(w.log().match(/"result":"authorized"/g)||[]).length>=counts[i]+perTenant)));
  for(const group of controllers)for(let j=0;j<cancelPerTenant;j++)group[j].abort();
  keys([rec(tokens[2],tenants[0],'intermediate-a'),rec(tokens[1],tenants[1],'old-b')]);
  keys([rec(tokens[3],tenants[0],'new-a','2099-01-01T00:00:00Z'),rec(tokens[4],tenants[1],'intermediate-b')]);
  keys([rec(tokens[3],tenants[0],'new-a','2099-01-01T00:00:00Z'),rec(tokens[1],tenants[1],'old-b'),rec(tokens[4],tenants[1],'new-b','2099-01-01T00:00:00Z')]);
  setClock('2030-01-01T00:00:00Z');
  workers.forEach(w=>process.kill(w.child(),'SIGUSR1'));
  for(const p of held)assert.equal((await p).status,200);
  for(const group of pending)for(const p of group){const x=await p;if(x.status===401)rejected++;else if(x.error==='AbortError')cancelled++;else if(x.status===200){executed++;violations++}else unexpected++}
  assert.equal(rejected,2*(perTenant-cancelPerTenant));assert.equal(cancelled,2*cancelPerTenant);assert.equal(executed,0);assert.equal(unexpected,0);
  for(const w of workers)assert.doesNotMatch(w.log(),/WORKER_EXECUTED queued-/,'no canceled or rejected queued request may reach the backend');
  for(let i=0;i<2;i++){const token=i?tokens[4]:tokens[3];assert.equal((await workers[i].request(token,'recovery-'+i)).status,200);const cross=await workers[1-i].request(token,'cross-'+i);if(cross.status!==403)tenantViolations++}
  assert.equal(tenantViolations,0);
  for(const w of workers){await w.barrier(()=>w.log().includes('WORKER_EXECUTED recovery-'));assert.doesNotMatch(w.log(),/WORKER_EXECUTED queued-/,'no canceled or rejected queued request may reach the backend');}
  console.log(JSON.stringify({status:'PASS',workers:2,tenants:2,queued_submitted:2*perTenant,queued_executed:executed,queued_rejected:rejected,client_cancelled:cancelled,authorization_violations:violations,tenant_isolation_violations:tenantViolations,unexpected_failures:unexpected,recovery_successes:2,already_executing_completions:2}));
 }finally{workers.forEach(w=>w.proc.kill('SIGTERM'));fs.rmSync(dir,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1});
