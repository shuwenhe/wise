'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto'),net=require('node:net');
const {spawn}=require('node:child_process');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'wise-queue-auth-')),keyFile=path.join(dir,'keys'),clockFile=path.join(dir,'clock');
const tenant='00000000-0000-0000-0000-000000000001',other='00000000-0000-0000-0000-000000000002';
const a=Buffer.alloc(32,1).toString('base64url'),b=Buffer.alloc(32,2).toString('base64url');
const rec=(key,extra={})=>({id:'principal',sha256:crypto.createHash('sha256').update(key).digest('hex'),tenant_id:tenant,role:'reader',expires_at:'2030-01-01T00:00:00Z',...extra});
function keys(entries){const tmp=keyFile+'.next';fs.writeFileSync(tmp,JSON.stringify({keys:entries}),{mode:0o600});fs.renameSync(tmp,keyFile)}
function clock(date){fs.writeFileSync(clockFile,String(Date.parse(date)))}
(async()=>{
 const socket=net.createServer();await new Promise(r=>socket.listen(0,'127.0.0.1',r));const port=socket.address().port;await new Promise(r=>socket.close(r));
 clock('2028-01-01T00:00:00Z');keys([rec(a)]);
 const server=spawn(process.execPath,[path.resolve(__dirname,'../adapters/http/server.js')],{env:{...process.env,PORT:String(port),WISE_AUTH_MODE:'api_key',WISE_API_KEYS_FILE:keyFile,WISE_TENANT_ID:tenant,WISE_MAX_QUEUE:'1',WISE_TIMEOUT_MS:'10000',WISE_BINARY:path.resolve(__dirname,'fixtures/auth-barrier-worker.js'),WISE_TEST_CLOCK_FILE:clockFile,NODE_OPTIONS:`--require=${path.resolve(__dirname,'fixtures/auth-clock.js')}`},stdio:['ignore','ignore','pipe']});
 let log='';const waiters=[];server.stderr.on('data',chunk=>{log+=chunk;for(const f of [...waiters])f()});
 function waitFor(pred){return new Promise((resolve,reject)=>{const timer=setTimeout(()=>{waiters.splice(waiters.indexOf(check),1);reject(Error('barrier timed out: '+log))},5000);function check(){if(pred()){clearTimeout(timer);waiters.splice(waiters.indexOf(check),1);resolve()}}waiters.push(check);check()})}
 const request=(key,id)=>fetch(`http://127.0.0.1:${port}/api/v1/rpc`,{method:'POST',headers:{authorization:'Bearer '+key},body:JSON.stringify({id,method:'health.check',params:{}}),signal:AbortSignal.timeout(10000)});
 try{
  await new Promise((resolve,reject)=>{let attempts=0;const tick=()=>{const c=net.connect(port,'127.0.0.1');c.on('connect',()=>{c.destroy();resolve()});c.on('error',()=>{if(++attempts>100)reject(Error('server not ready'));else setTimeout(tick,10)})};tick()});
  const worker=Number(fs.readFileSync(`/proc/${server.pid}/task/${server.pid}/children`,'utf8').trim().split(/\s+/)[0]);
  let sequence=0;
  async function scenario(name,change,expected){
    keys([rec(a)]);clock('2028-01-01T00:00:00Z');
    const heldCount=(log.match(/WORKER_HELD/g)||[]).length;
    const first=request(a,'hold-'+(++sequence));await waitFor(()=>(log.match(/WORKER_HELD/g)||[]).length>heldCount);
    const count=(log.match(/"result":"authorized"/g)||[]).length;
    const queued=request(a,name);await waitFor(()=>(log.match(/"result":"authorized"/g)||[]).length>count);
    change();process.kill(worker,'SIGUSR1');
    assert.equal((await first).status,200);
    const result=await queued;assert.equal(result.status,expected,name);
    if(expected===200)assert.equal((await result.json()).executed,name);
    clock('2028-01-01T00:00:00Z');keys([rec(b)]);assert.equal((await request(b,'recovery-'+sequence)).status,200,'recovery after '+name);
    console.log(name+': PASS');
  }
  await scenario('normal',()=>{},200);
  await scenario('expiration',()=>clock('2030-01-01T00:00:00Z'),401);
  await scenario('rotation',()=>keys([rec(b)]),401);
  await scenario('revocation',()=>keys([]),401);
  await scenario('tenant substitution',()=>keys([rec(a,{tenant_id:other})]),401);
  await scenario('principal substitution',()=>keys([rec(a,{id:'other-principal'})]),401);
  await scenario('role change',()=>keys([rec(a,{role:'analyst'})]),401);
  // Rotation after dispatch cannot retroactively cancel an already executing call.
  clock('2028-01-01T00:00:00Z');keys([rec(a)]);
  const before=(log.match(/WORKER_HELD/g)||[]).length;
  const started=request(a,'hold-linearization');
  await waitFor(()=>(log.match(/WORKER_HELD/g)||[]).length>before);
  keys([rec(b)]);process.kill(worker,'SIGUSR1');
  assert.equal((await started).status,200,'rotation after execution start is not retroactive');
  assert.equal((await request(a,'after-rotation')).status,401);
  assert.equal((await request(b,'after-rotation-recovery')).status,200);
  console.log('linearization before and after rotation: PASS');
  // A caller cannot mutate or replace the captured principal context.
  keys([rec(a,{expires_at:'2099-01-01T00:00:00Z'})]);
  process.env.WISE_AUTH_MODE='api_key';process.env.WISE_API_KEYS_FILE=keyFile;process.env.WISE_TENANT_ID=tenant;
  const {authenticate,reauthorize}=require('../adapters/http/auth');
  const identity=authenticate({headersDistinct:{authorization:['Bearer '+a]}});
  assert.ok(identity&&Object.isFrozen(identity));
  assert.throws(()=>{identity.tenant=other},TypeError);
  assert.equal(identity.tenant,tenant);
  assert.equal(reauthorize({...identity,tenant:other},'health.check'),false);
  assert.equal(reauthorize(identity,'health.check'),true);
  console.log('immutable identity and forged context rejection: PASS');
  assert.ok(!log.includes(a)&&!log.includes(b),'audit logs must not contain credentials');
  console.log('seven queue scenarios and seven recovery requests: PASS');
 }finally{server.kill('SIGTERM');fs.rmSync(dir,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1});
