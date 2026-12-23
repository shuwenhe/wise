const assert = require('node:assert/strict');
const {spawn} = require('node:child_process');
const net = require('node:net');
const path = require('node:path');
const delay = ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{
 const socket=net.createServer(); await new Promise(r=>socket.listen(0,'127.0.0.1',r)); const port=socket.address().port; await new Promise(r=>socket.close(r));
 const child=spawn(process.execPath,[path.resolve(__dirname,'../adapters/http/server.js')],{env:{...process.env,PORT:String(port),WISE_TIMEOUT_MS:'600',WISE_MAX_QUEUE:'1',WISE_BINARY:path.resolve(__dirname,'fixtures/stalled-worker.js')},stdio:'ignore'});
 const url=`http://127.0.0.1:${port}/healthz`;
 try {
  let ready=false; for(let i=0;i<100&&!ready;i++){ready=await new Promise(r=>{let c=net.connect(port,'127.0.0.1');c.on('connect',()=>{c.destroy();r(true)});c.on('error',()=>r(false))});if(!ready)await delay(20)} assert.ok(ready);
  const a=fetch(url); await delay(50); const b=fetch(url); await delay(50); const c=await fetch(url); assert.equal(c.status,429); const [x,y]=await Promise.all([a,b]); assert.ok([502,504].includes(x.status)); assert.ok([502,504].includes(y.status));
  await delay(300); const d=await fetch(url); assert.ok([502,504].includes(d.status)); console.log('queue saturation and recovery: PASS');
 } finally {child.kill('SIGTERM')}
})().catch(e=>{console.error(e);process.exitCode=1});
