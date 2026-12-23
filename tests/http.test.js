const assert = require('node:assert/strict');
const {spawn} = require('node:child_process');
const net = require('node:net');
const path = require('node:path');
(async () => {
  const listener = net.createServer();
  await new Promise(r => listener.listen(0,'127.0.0.1',r));
  const port = listener.address().port;
  await new Promise(r => listener.close(r));
  const adapter = spawn(process.execPath,[path.resolve(__dirname,'../adapters/http/server.js')],{env:{...process.env,PORT:String(port)},stdio:['ignore','pipe','inherit']});
  try {
    let response;
    for (let i=0;i<100;i++) { try { response = await fetch(`http://127.0.0.1:${port}/healthz`); break; } catch { await new Promise(r=>setTimeout(r,30)); } }
    assert.ok(response, 'adapter failed to start');
    const health = await response.json();
    assert.equal(health.result.runtime,'S');
    const req = {id:'proof',method:'health.check',params:{}};
    response = await fetch(`http://127.0.0.1:${port}/api/v1/rpc`,{method:'POST',body:JSON.stringify(req)});
    const result = await response.json();
    assert.equal(result.id,'proof');
    assert.equal(result.result.process_instance_id, health.result.process_instance_id);
    const direct = require('node:child_process').spawnSync(path.resolve(__dirname,'../build/wise-server'),[],{input:JSON.stringify(req)+'\n',encoding:'utf8'});
    assert.notEqual(JSON.parse(direct.stdout).result.process_instance_id,result.result.process_instance_id);
    const children = require('node:fs').readFileSync(`/proc/${adapter.pid}/task/${adapter.pid}/children`,'utf8').trim().split(/\s+/);
    assert.ok(children[0]); process.kill(Number(children[0]),'SIGKILL');
    await new Promise(r=>setTimeout(r,100));
    response = await fetch(`http://127.0.0.1:${port}/healthz`,{signal:AbortSignal.timeout(2000)});
    assert.ok([502,503].includes(response.status));
    await new Promise(r=>setTimeout(r,400));
    response=await fetch(`http://127.0.0.1:${port}/api/v1/rpc`,{method:'POST',body:'{bad'});
    assert.equal((await response.json()).ok,false);
    response=await fetch(`http://127.0.0.1:${port}/healthz`);
    const recovered=await response.json();
    assert.equal(recovered.ok,true);
    assert.notEqual(recovered.result.process_instance_id,health.result.process_instance_id);
    console.log('HTTP IPC and process failure: PASS');
  } finally { adapter.kill('SIGTERM'); }
})().catch(e=>{console.error(e);process.exitCode=1});
