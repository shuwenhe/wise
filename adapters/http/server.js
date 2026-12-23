'use strict';
const http = require('node:http');
const {spawn} = require('node:child_process');
const path = require('node:path');
const readline = require('node:readline');
const {authenticate,authorize,reauthorize}=require('./auth');
const neurxClient = require('../neurx/backend');
const decisionsClient = require('../neurx/decisions_client');
const binary = process.env.WISE_BINARY || path.resolve(__dirname, '../../build/wise-server');
function setting(name, fallback, min, max) {
  const raw = process.env[name];
  if (raw === undefined) return fallback;
  if (!/^\d+$/.test(raw) || Number(raw) < min || Number(raw) > max || !Number.isSafeInteger(Number(raw))) throw new Error(`invalid ${name}`);
  return Number(raw);
}
const timeout = setting('WISE_TIMEOUT_MS', 5000, 1, 3600000);
const maxQueue = setting('WISE_MAX_QUEUE', 128, 0, 100000);
const neurxMaxBody = setting('WISE_NEURX_MAX_BODY_BYTES', 65536, 1, 1048576);
const neurxMaxConcurrency = setting('WISE_NEURX_MAX_CONCURRENCY', 8, 0, 256);
let neurxActive = 0;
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
  const sEnv = {PATH:process.env.PATH, WISE_DB_READY:dbEnabled?'1':'0', WISE_TENANT_ID:process.env.WISE_TENANT_ID||'', WISE_CURRENCY:process.env.WISE_CURRENCY||'CNY'};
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
  while (queue.length && !active) {
    const item=queue.shift();
    // This synchronous credential snapshot immediately precedes the backend write.
    if (item.identity && !reauthorize(item.identity,item.method)) { finish(item,401,'unauthorized'); continue; }
    active=item;
    child.stdin.write(active.body+'\n');
  }
}
function submit(res, body, identity = null, method = null) {
  if (shuttingDown || !child) return res.writeHead(503).end('backend unavailable');
  if (active && queue.length >= maxQueue) return res.writeHead(429).end('queue full');
  const item = {res,body,identity,method,done:false};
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
function handleDecisionsAnalyze(req, res, identity) {
  if (neurxActive >= neurxMaxConcurrency) return res.writeHead(429).end('neurx concurrency limit reached');
  if (!process.env.NEURX_BASE_URL) return res.writeHead(503).end('neurx not configured');

  // Authorization: analyst role only
  if (!identity.development && identity.role !== 'analyst') {
    req.resume(); return res.writeHead(403).end('analyst role required');
  }

  const chunks = []; let bytes = 0, rejected = false;
  req.on('data', chunk => {
    bytes += chunk.length;
    if (bytes > neurxMaxBody) { if (!rejected) { rejected = true; res.writeHead(413).end('request too large'); } }
    else if (!rejected) chunks.push(chunk);
  });
  req.on('end', async () => {
    if (rejected || res.destroyed) return;
    let body;
    try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { return res.writeHead(400).end('invalid JSON'); }
    if (!body || typeof body !== 'object') return res.writeHead(400).end('body must be a JSON object');

    if (!identity.development) {
      const tenant = process.env.WISE_TENANT_ID || '';
      if (identity.tenant !== tenant) return res.writeHead(403).end('tenant mismatch');
    }

    if (!reauthorize(identity,'decisions.analyze')) return res.writeHead(401).end('unauthorized');
    neurxActive++;
    const reqId = body.request_id || `wise-decisions-${Date.now()}`;
    let client;
    try { client = neurxClient.getClient(); } catch (err) {
      neurxActive--;
      return res.destroyed ? undefined : res.writeHead(503).end(JSON.stringify({error: err.message, request_id: reqId}));
    }
    try {
      const result = await decisionsClient.analyze(body, reqId);
      result._wise_tenant = identity.development ? 'dev' : identity.tenant;
      if (!res.destroyed) res.writeHead(200, {'content-type': 'application/json'}).end(JSON.stringify(result));
    } catch (err) {
      if (!res.destroyed) res.writeHead(502).end(JSON.stringify({error: err.message, request_id: reqId}));
    } finally { neurxActive--; }
  });
}
function handleNeurxInference(req, res, identity) {
  if (neurxActive >= neurxMaxConcurrency) return res.writeHead(429).end('neurx concurrency limit reached');
  if (!process.env.NEURX_BASE_URL) return res.writeHead(503).end('neurx not configured');

  const chunks = []; let bytes = 0, rejected = false;
  req.on('data', chunk => {
    bytes += chunk.length;
    if (bytes > neurxMaxBody) { if (!rejected) { rejected = true; res.writeHead(413).end('request too large'); } }
    else if (!rejected) chunks.push(chunk);
  });
  req.on('end', async () => {
    if (rejected || res.destroyed) return;
    let body;
    try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { return res.writeHead(400).end('invalid JSON'); }
    if (!body || typeof body !== 'object') return res.writeHead(400).end('body must be a JSON object');
    if (!Array.isArray(body.messages)) return res.writeHead(400).end('messages array required');

    // Tenant isolation: reject requests from wrong tenant (non-development mode).
    if (!identity.development) {
      const tenant = process.env.WISE_TENANT_ID || '';
      if (identity.tenant !== tenant) return res.writeHead(403).end('tenant mismatch');
    }

    if (!reauthorize(identity,'health.check')) return res.writeHead(401).end('unauthorized');
    neurxActive++;
    const timeoutMs = typeof body.timeout_ms === 'number' ? Math.min(body.timeout_ms, 120000) : 30000;
    const reqId = body.request_id || `wise-${Date.now()}`;

    let client;
    try { client = neurxClient.getClient(); } catch (err) {
      neurxActive--;
      // Configuration error (e.g. missing NEURX_API_KEY) — no fallback.
      return res.destroyed ? undefined : res.writeHead(503).end(JSON.stringify({error: err.message, request_id: reqId}));
    }

    try {
      const result = await client.chatCompletion(body.messages, {
        model: body.model || undefined,
        temperature: body.temperature,
        max_tokens: body.max_tokens,
        timeout_ms: timeoutMs,
        request_id: reqId,
      });
      result._wise_request_id = reqId;
      result._wise_tenant = identity.development ? 'dev' : identity.tenant;
      // _neurx_backend_type is already set by the client (native-neurx or ollama-dev).
      if (!res.destroyed) res.writeHead(200, {'content-type': 'application/json'}).end(JSON.stringify(result));
    } catch (err) {
      if (!res.destroyed) {
        // Error message is already sanitised by the client (no credentials).
        // Do NOT silently retry with Ollama — fail explicitly.
        res.writeHead(502).end(JSON.stringify({error: err.message, request_id: reqId, backend: process.env.NEURX_BACKEND || 'native'}));
      }
    } finally {
      neurxActive--;
    }
  });
}
const server = http.createServer((req,res) => {
  if (shuttingDown) return res.writeHead(503).end('shutting down');
  if (req.method === 'GET' && req.url === '/healthz') return submit(res, '{"id":"healthz","method":"health.check","params":{}}');
  if (req.method === 'POST' && req.url === '/api/v1/neurx/completions') {
    const identity = authenticate(req);
    if (!identity) { req.resume(); return res.writeHead(401, {'www-authenticate': 'Bearer'}).end('unauthorized'); }
    if (!authorize(identity,'health.check')) { req.resume(); return res.writeHead(403).end('forbidden'); }
    return handleNeurxInference(req, res, identity);
  }
  if (req.method === 'POST' && req.url === '/api/v1/neurx/analyze') {
    const identity = authenticate(req);
    if (!identity) { req.resume(); return res.writeHead(401, {'www-authenticate': 'Bearer'}).end('unauthorized'); }
    if (!authorize(identity,'decisions.analyze')) { req.resume(); return res.writeHead(403).end('forbidden'); }
    return handleDecisionsAnalyze(req, res, identity);
  }
  if (req.method !== 'POST' || req.url !== '/api/v1/rpc') return res.writeHead(404).end();
  const identity=authenticate(req);
  if (!identity) { req.resume(); return res.writeHead(401,{'www-authenticate':'Bearer'}).end('unauthorized'); }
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
    let method=null;
    if (!identity.development) {
      let request; try { request=JSON.parse(body); } catch { return res.writeHead(400).end('invalid JSON'); }
      if (!request || typeof request.method!=='string' || !authorize(identity,request.method)) return res.writeHead(403).end('forbidden');
      method=request.method;
    }
    submit(res,body,identity,method);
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
