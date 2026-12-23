'use strict';
const http = require('node:http');
const {spawn} = require('node:child_process');
const path = require('node:path');
const readline = require('node:readline');
const binary = process.env.WISE_BINARY || path.resolve(__dirname, '../../build/wise-server');
function setting(name, fallback, min, max) {
  const raw = process.env[name];
  if (raw === undefined) return fallback;
  if (!/^\d+$/.test(raw) || Number(raw) < min || Number(raw) > max || !Number.isSafeInteger(Number(raw))) throw new Error(`invalid ${name}`);
  return Number(raw);
}
const timeout = setting('WISE_TIMEOUT_MS', 5000, 1, 3600000);
const maxQueue = setting('WISE_MAX_QUEUE', 128, 0, 100000);
const maxBody = setting('WISE_MAX_BODY_BYTES', 8192, 1, 8192);
const restartDelay = setting('WISE_RESTART_DELAY_MS', 250, 10, 60000);
let child = null, active = null, queue = [], restarting = null, shuttingDown = false;
function finish(item, status, body, contentType) {
  if (item.done) return;
  item.done = true; clearTimeout(item.timer);
  item.res.removeListener('close', item.onClose);
  if (!item.res.destroyed && !item.res.writableEnded) {
    item.res.writeHead(status, contentType ? {'content-type':contentType} : {});
    item.res.end(body);
  }
}
function failAll(status = 502, message = 'backend unavailable') {
  if (active) { const item = active; active = null; finish(item,status,message); }
  const waiting = queue; queue = [];
  for (const item of waiting) finish(item,status,message);
}
function stopWorker(worker) {
  if (!worker || worker !== child) return;
  child = null;
  worker.stdin.destroy(); worker.kill('SIGKILL');
  failAll();
  if (!shuttingDown && !restarting) restarting = setTimeout(() => { restarting = null; startWorker(); }, restartDelay);
}
function startWorker() {
  if (shuttingDown || child) return;
  const dbEnabled = Boolean(process.env.WISE_DATABASE_URL);
  const sEnv = {...process.env, WISE_DB_READY:dbEnabled?'1':'0'}; delete sEnv.WISE_DATABASE_URL;
  const worker = spawn(binary, [], {stdio:dbEnabled?['pipe','pipe','inherit','pipe']:['pipe','pipe','inherit'],env:sEnv});
  if (dbEnabled) {
    const db = spawn(process.execPath,[path.resolve(__dirname,'../postgres/worker.js')],{stdio:['pipe','pipe','inherit'],env:process.env});
    worker.stdio[3].pipe(db.stdin); db.stdout.pipe(worker.stdio[3]);
    db.stdin.on('error',()=>{}); worker.stdio[3].on('error',()=>{});
    db.on('error',()=>stopWorker(worker)); db.on('exit',()=>stopWorker(worker));
    worker.on('exit',()=>{db.stdin.destroy(); db.kill('SIGTERM')});
  }
  child = worker;
  worker.on('error', () => stopWorker(worker));
  worker.on('exit', () => stopWorker(worker));
  worker.stdin.on('error', () => stopWorker(worker));
  const lines = readline.createInterface({input:worker.stdout});
  lines.on('line', line => {
    if (worker !== child) return;
    if (!active) return stopWorker(worker);
    const item = active; active = null;
    finish(item,200,line,'application/json'); pump();
  });
}
function pump() {
  if (!child || active || !queue.length || shuttingDown) return;
  active = queue.shift();
  child.stdin.write(active.body+'\n');
}
function submit(res, body) {
  if (shuttingDown || !child) return res.writeHead(503).end('backend unavailable');
  if (active && queue.length >= maxQueue) return res.writeHead(429).end('queue full');
  const item = {res,body,done:false};
  item.onClose = () => {
    if (item.done) return;
    if (active === item) { active = null; finish(item,499,''); stopWorker(child); }
    else { queue = queue.filter(x => x !== item); finish(item,499,''); }
  };
  res.once('close', item.onClose);
  item.timer = setTimeout(() => {
    if (item.done) return;
    if (active === item) { active = null; finish(item,504,'backend timeout'); stopWorker(child); }
    else { queue = queue.filter(x => x !== item); finish(item,504,'backend timeout'); }
  }, timeout);
  queue.push(item); pump();
}
const server = http.createServer((req,res) => {
  if (shuttingDown) return res.writeHead(503).end('shutting down');
  if (req.method === 'GET' && req.url === '/healthz') return submit(res, '{"id":"healthz","method":"health.check","params":{}}');
  if (req.method !== 'POST' || req.url !== '/api/v1/rpc') return res.writeHead(404).end();
  const chunks = []; let bytes = 0, rejected = false;
  req.on('data', chunk => {
    bytes += chunk.length;
    if (bytes > maxBody) { if (!rejected) { rejected=true; res.writeHead(413).end('request too large'); } }
    else if (!rejected) chunks.push(chunk);
  });
  req.on('end', () => {
    if (rejected || res.destroyed || shuttingDown) { if (!rejected && !res.destroyed) res.writeHead(503).end('shutting down'); return; }
    let body;
    try { body = new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks)); } catch { return res.writeHead(400).end('invalid UTF-8'); }
    if (body.includes('\n') || body.includes('\r')) return res.writeHead(400).end('body must be one NDJSON line');
    submit(res,body);
  });
});
server.listen(setting('PORT',8080,0,65535),'127.0.0.1');
startWorker();
function shutdown() {
  if (shuttingDown) return;
  shuttingDown = true;
  if (restarting) { clearTimeout(restarting); restarting=null; }
  failAll(503,'shutting down');
  server.close(); server.closeIdleConnections();
  setTimeout(() => server.closeAllConnections(), 250).unref();
  if (child) { const worker=child; child=null; worker.stdin.destroy(); worker.kill('SIGKILL'); }
}
process.on('SIGTERM',shutdown); process.on('SIGINT',shutdown);
