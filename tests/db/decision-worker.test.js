'use strict';
const assert=require('node:assert/strict'),{spawn}=require('node:child_process'),readline=require('node:readline'),path=require('node:path');
(async()=>{
 const p=spawn(process.execPath,[path.resolve(__dirname,'../../adapters/postgres/worker.js')],{env:process.env,stdio:['pipe','pipe','pipe']});let err='';p.stderr.on('data',c=>err+=c);const it=readline.createInterface({input:p.stdout})[Symbol.asyncIterator]();let n=0;
 async function call(op,fields={}){const id=String(++n);p.stdin.write(JSON.stringify({id,op,...fields})+'\n');const x=await Promise.race([it.next(),new Promise((_,reject)=>setTimeout(()=>reject(Error('worker timeout '+err)),5000))]);assert.equal(x.done,false);const r=JSON.parse(x.value);assert.equal(r.id,id);return r}
 const a='00000000-0000-0000-0000-000000000001',b='00000000-0000-0000-0000-000000000002';
 try{
  assert.equal((await call('begin',{tenant:a})).ok,true);
  const c=await call('decision_create',{principal:'analyst-service',payload:{request_id:'req-1',user_question:'Explain',analysis:'AI generated',source_status:'unverified'}});assert.equal(c.ok,true,JSON.stringify(c));assert.match(c.decision_id,/^[0-9a-f-]{36}$/);assert.equal((await call('commit')).ok,true);
  assert.equal((await call('begin',{tenant:a})).ok,true);const found=await call('decision_get',{principal:'analyst-service',decision_id:c.decision_id});assert.equal(found.ok,true);assert.equal(found.record.payload.analysis,'AI generated');assert.equal(found.record.events.length,1);assert.equal(found.record.events[0].principal_id,'analyst-service');assert.equal((await call('commit')).ok,true);
  assert.equal((await call('begin',{tenant:b})).ok,true);const hidden=await call('decision_get',{principal:'analyst-service',decision_id:c.decision_id});assert.equal(hidden.ok,true);assert.equal(hidden.record,null);assert.equal((await call('commit')).ok,true);
  assert.equal((await call('begin',{tenant:a})).ok,true);const rolled=await call('decision_create',{principal:'analyst-service',payload:{request_id:'rollback'}});assert.equal(rolled.ok,true);assert.equal((await call('rollback')).ok,true);
  assert.equal((await call('begin',{tenant:a})).ok,true);assert.equal((await call('decision_get',{principal:'analyst-service',decision_id:rolled.decision_id})).record,null);assert.equal((await call('commit')).ok,true);
  assert.equal((await call('begin',{tenant:a})).ok,true);assert.equal((await call('decision_get',{decision_id:c.decision_id})).ok,false);
  assert.equal((await call('begin',{tenant:a})).ok,true);assert.equal((await call('decision_create',{principal:'bad\nprincipal',payload:{}})).ok,false);
  p.stdin.end();await new Promise(r=>p.on('exit',r));console.log('decision worker create, audit, isolation and rollback: PASS');
 }finally{p.kill()}
})().catch(e=>{console.error(e);process.exitCode=1});
