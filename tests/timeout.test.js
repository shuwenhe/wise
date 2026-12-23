const assert = require('node:assert/strict');
const {spawn} = require('node:child_process');
const net = require('node:net');
const path = require('node:path');
(async () => {
  const socket = net.createServer();
  await new Promise(r => socket.listen(0,'127.0.0.1',r));
  const port = socket.address().port;
  await new Promise(r => socket.close(r));
  const adapter = spawn(process.execPath,[path.resolve(__dirname,'../adapters/http/server.js')],{env:{...process.env,PORT:String(port),WISE_TIMEOUT_MS:'200',WISE_BINARY:path.resolve(__dirname,'fixtures/stalled-worker.js')},stdio:'ignore'});
  try {
    let ready = false;
    for (let i=0;i<100 && !ready;i++) {
      ready = await new Promise(resolve => { const c=net.connect(port,'127.0.0.1'); c.on('connect',()=>{c.destroy();resolve(true)}); c.on('error',()=>resolve(false)); });
      if (!ready) await new Promise(r=>setTimeout(r,20));
    }
    assert.ok(ready);
    const url=`http://127.0.0.1:${port}/healthz`;
    const responses=await Promise.all([fetch(url,{signal:AbortSignal.timeout(2000)}), fetch(url,{signal:AbortSignal.timeout(2000)})]);
    assert.ok([502,504].includes(responses[0].status));
    assert.ok([502,504].includes(responses[1].status));
    assert.ok(responses.some(r=>r.status === 504));
    console.log('active and queued timeout: PASS');
  } finally { adapter.kill('SIGTERM'); }
})().catch(e=>{console.error(e);process.exitCode=1});
