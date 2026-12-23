'use strict';
const http = require('node:http');
const {spawn} = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');
const readline = require('node:readline');
const {EventEmitter}=require('node:events');
const {randomUUID}=require('node:crypto');
const evidenceTools=require('../neurx/evidence');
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

// ── Analysis history store + SSE pub/sub ──────────────────────────────────
const analysisStore = [];   // newest first, capped at 30
const analysisClients = new Set();

function publishAnalysis(record) {
  analysisStore.unshift(record);
  if (analysisStore.length > 30) analysisStore.pop();
  for (const r of analysisClients) {
    if (r.destroyed) { analysisClients.delete(r); continue; }
    r.write(`event: analysis\ndata: ${JSON.stringify(record)}\n\n`);
  }
}

function handleAnalysisEvents(req, res) {
  res.writeHead(200, {
    'content-type': 'text/event-stream; charset=utf-8',
    'cache-control': 'no-cache', 'connection': 'keep-alive', 'x-accel-buffering': 'no',
  });
  if (analysisStore.length) {
    res.write(`event: history\ndata: ${JSON.stringify(analysisStore)}\n\n`);
  }
  analysisClients.add(res);
  const ka = setInterval(() => {
    if (res.destroyed) { clearInterval(ka); analysisClients.delete(res); }
    else res.write(': ka\n\n');
  }, 25000);
  res.on('close', () => { clearInterval(ka); analysisClients.delete(res); });
}

async function handleFilesAnalyze(req, res) {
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
    if (neurxActive >= neurxMaxConcurrency) return res.writeHead(429).end('busy');
    neurxActive++;
    const reqId = `filescan-${Date.now()}`;
    let client;
    try { client = neurxClient.getClient(); } catch (err) {
      neurxActive--;
      return res.writeHead(503).end(JSON.stringify({error: err.message}));
    }
    try {
      const result = await decisionsClient.analyze(body, reqId);
      const record = {
        id: reqId,
        scan_path: body.scan_path || body.analysis_type || '/',
        timestamp: new Date().toISOString(),
        metrics: body.metrics || {},
        question: body.question || '',
        ai_analysis: result.ai_analysis,
        ai_model: result.ai_model,
        ai_backend: result.ai_backend,
        prompt_tokens: result.prompt_tokens,
        completion_tokens: result.completion_tokens,
        disclaimer: result.disclaimer,
      };
      publishAnalysis(record);
      if (!res.destroyed) res.writeHead(200, {'content-type': 'application/json'}).end(JSON.stringify(record));
    } catch (err) {
      if (!res.destroyed) res.writeHead(502).end(JSON.stringify({error: err.message, request_id: reqId}));
    } finally { neurxActive--; }
  });
}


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
// Internal requests use the same bounded queue, timeouts and reauthorization as HTTP RPC.
function internalRequest(parent, body, identity) {
  return new Promise((resolve,reject)=>{
    const proxy=new EventEmitter(); proxy.destroyed=false; proxy.writableEnded=false;
    let status=500;
    const onClose=()=>{proxy.destroyed=true;proxy.emit('close');reject(Error('client disconnected'))};
    parent.once('close',onClose);
    proxy.writeHead=(s)=>{status=s;return proxy};
    proxy.end=(data)=>{proxy.writableEnded=true;parent.removeListener('close',onClose);if(status!==200)return reject(Object.assign(Error('backend request failed'),{status}));try{resolve(JSON.parse(data))}catch{reject(Error('invalid backend response'))}};
    if(parent.destroyed){parent.removeListener('close',onClose);return reject(Error('client disconnected'))}
    submit(proxy,body,identity,'decisions.analyze');
  });
}
function handleEvidence(req,res,identity) {
  if(identity.development||identity.role!=='analyst') {req.resume();return res.writeHead(403).end('analyst service identity required')}
  if(neurxActive>=neurxMaxConcurrency){req.resume();return res.writeHead(429).end('neurx concurrency limit reached')}
  const chunks=[];let size=0,rejected=false;
  req.on('data',chunk=>{size+=chunk.length;if(size>maxBody){if(!rejected){rejected=true;res.writeHead(413).end('request too large')}}else if(!rejected)chunks.push(chunk)});
  req.on('end',async()=>{
    if(rejected||res.destroyed)return;
    let body;try{body=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks)))}catch{return res.writeHead(400).end('invalid JSON')}
    if(!body||Array.isArray(body)||typeof body!=='object'||Object.keys(body).some(k=>!['request_id','question','period','compare_to'].includes(k))||typeof body.question!=='string'||!body.question.trim()||body.question.length>1000||!/^\d{4}-(0[1-9]|1[0-2])$/.test(body.period)||!/^\d{4}-(0[1-9]|1[0-2])$/.test(body.compare_to)||body.period.startsWith('0000')||body.compare_to.startsWith('0000')||(body.request_id!==undefined&&(typeof body.request_id!=='string'||!/^[A-Za-z0-9_.-]{1,64}$/.test(body.request_id))))return res.writeHead(400).end('invalid request');
    try { if(neurxClient.selectedBackend()!=='native'||!process.env.NEURX_BASE_URL)return res.writeHead(503).end('native backend required'); } catch { return res.writeHead(503).end('native backend required'); }
    if(!reauthorize(identity,'decisions.analyze'))return res.writeHead(401).end('unauthorized');
    if(neurxActive>=neurxMaxConcurrency)return res.writeHead(429).end('neurx concurrency limit reached');
    neurxActive++;const requestId=body.request_id||randomUUID();let client,inference=false;
    const cancel=()=>{if(inference&&client)client.cancel(requestId).catch(()=>{})};res.once('close',cancel);
    try {
      const calc=await internalRequest(res,JSON.stringify({id:requestId,method:'analytics.compare_periods',params:{period:body.period,compare_to:body.compare_to}}),identity);
      if(!calc.ok||calc.id!==requestId)throw Error('calculation unavailable');
      const evidence=evidenceTools.buildEvidence(identity.tenant,requestId,calc.result);
      if(!reauthorize(identity,'decisions.analyze'))throw Object.assign(Error('unauthorized'),{status:401});
      client=neurxClient.getClient();inference=true;
      const prompt=evidenceTools.buildModelPrompt(evidence,body.question);
      const answer=await client.chatCompletion([{role:'user',content:prompt}],{request_id:requestId,max_tokens:64,timeout_ms:120000});inference=false;
      if(res.destroyed)return;
      if(answer._neurx_backend_type!=='native-neurx'||typeof answer.model!=='string'||answer.model!==process.env.NEURX_MODEL)throw Error('backend identity mismatch');
      const validation=evidenceTools.validateAnalysis(answer.choices?.[0]?.message?.content||'',evidence);
      if(!validation.ok)throw Object.assign(Error('model output rejected'),{status:422});
      const observations=evidenceTools.verifiedObservations(evidence);
      const payload={tenant_id:identity.tenant,principal_id:identity.id,request_id:requestId,observations,user_question:{classification:'UNVERIFIED_INPUT',value:body.question},evidence,model_identity:answer.model,backend_identity:answer._neurx_backend_type,analysis:validation.recommendations,recommendations:validation.recommendations,risks:validation.risks,assumptions:validation.hypotheses,missing_information:evidence.missing_information,validation:{ok:true,method:'restricted_recommendation_schema'},human_approval:{status:'pending',actor:null}};
      const line=JSON.stringify({id:requestId,method:'decisions.create',params:{payload},_wise_principal:identity.id});
      if(Buffer.byteLength(line)>8192)throw Object.assign(Error('evidence exceeds record limit'),{status:413});
      const saved=await internalRequest(res,line,identity);
      if(!saved.ok||saved.id!==requestId||!saved.result?.decision_id)throw Error('decision persistence failed');
      if(!res.destroyed)res.writeHead(200,{'content-type':'application/json'}).end(JSON.stringify({ok:true,result:{decision_id:saved.result.decision_id,evidence,observations,analysis:validation.recommendations,risks:validation.risks,hypotheses:validation.hypotheses,validation:payload.validation}}));
    }catch(err){if(!res.destroyed&&!res.writableEnded)res.writeHead(err.status||502).end(err.status===401?'unauthorized':err.status===422?'model output rejected':'evidence pipeline unavailable')}
    finally{if(inference&&client)client.cancel(requestId).catch(()=>{});res.removeListener('close',cancel);neurxActive--}
  });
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
    if (identity.development || typeof body.question !== 'string' || !body.question.trim() || body.question.length > 1000 || (body.request_id !== undefined && (typeof body.request_id !== 'string' || !/^[A-Za-z0-9_.-]{1,64}$/.test(body.request_id)))) return res.writeHead(400).end('invalid decision request');

    if (!identity.development) {
      const tenant = process.env.WISE_TENANT_ID || '';
      if (identity.tenant !== tenant) return res.writeHead(403).end('tenant mismatch');
    }

    if (!reauthorize(identity,'decisions.analyze')) return res.writeHead(401).end('unauthorized');
    if (neurxActive >= neurxMaxConcurrency) return res.writeHead(429).end('neurx concurrency limit reached');
    neurxActive++;
    const reqId = body.request_id || `wise-decisions-${Date.now()}`;
    let client;
    try { client = neurxClient.getClient(); } catch (err) {
      neurxActive--;
      return res.destroyed ? undefined : res.writeHead(503).end(JSON.stringify({error: err.message, request_id: reqId}));
    }
    try {
      const result = await decisionsClient.analyze(body, reqId);
      if (res.destroyed) return;
      const payload={tenant_id:identity.tenant,principal_id:identity.id,request_id:reqId,user_question:body.question,
        source_data_references:{status:'unverified',items:body.source_data_references||[]},
        financial_metrics:{status:'unverified',values:body.metrics||{}},verified_source_facts:[],deterministic_calculations:[],
        model_identity:result.ai_model,backend_identity:result.ai_backend,analysis:result.ai_analysis,
        recommendations:[],risks:[],assumptions:[],missing_information:['Source data and calculations have not been verified'],
        human_approval:{status:'pending',actor:null}};
      const line=JSON.stringify({id:reqId,method:'decisions.create',params:{payload},_wise_principal:identity.id});
      if (Buffer.byteLength(line)>8192) return res.writeHead(413).end('decision record too large');
      return submit(res,line,identity,'decisions.analyze');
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
    if (neurxActive >= neurxMaxConcurrency) return res.writeHead(429).end('neurx concurrency limit reached');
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

// Directories blocked for security — scanning would leak sensitive system data.
const SCAN_BLOCKED = ['/proc', '/sys', '/dev', '/run/secrets'];

function handleFilesScan(req, res) {
  const url = new URL(req.url, 'http://localhost');
  const rawPath = url.searchParams.get('path') || '/app/shuwen/wise';
  const maxFiles = Math.min(parseInt(url.searchParams.get('limit') || '8000', 10) || 8000, 20000);
  const maxDepth = Math.min(parseInt(url.searchParams.get('depth') || '10', 10) || 10, 20);

  const scanPath = path.normalize(rawPath);
  if (!path.isAbsolute(scanPath)) {
    return res.writeHead(400, {'content-type': 'application/json'}).end(JSON.stringify({error: 'path must be absolute'}));
  }
  if (SCAN_BLOCKED.some(b => scanPath === b || scanPath.startsWith(b + '/'))) {
    return res.writeHead(403, {'content-type': 'application/json'}).end(JSON.stringify({error: 'path is restricted'}));
  }

  res.writeHead(200, {
    'content-type': 'text/event-stream; charset=utf-8',
    'cache-control': 'no-cache',
    'connection': 'keep-alive',
    'x-accel-buffering': 'no',
    'access-control-allow-origin': '*',
  });

  let closed = false;
  res.on('close', () => { closed = true; });

  function send(event, data) {
    if (!closed && !res.destroyed) {
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    }
  }

  const stats = {
    files: 0, dirs: 0, bytes: 0, skipped: 0, startMs: Date.now(),
    extCounts: {}, sizeBuckets: {'<1K':0,'1K-10K':0,'10K-100K':0,'100K-1M':0,'>1M':0},
    largest: [], newest: [],
  };

  function bucket(size) {
    if (size < 1024) return '<1K';
    if (size < 10240) return '1K-10K';
    if (size < 102400) return '10K-100K';
    if (size < 1048576) return '100K-1M';
    return '>1M';
  }

  async function scan(dir, depth) {
    if (stats.files >= maxFiles || closed) return;
    if (depth > maxDepth) return;
    let entries;
    try { entries = await fs.promises.readdir(dir, {withFileTypes: true}); }
    catch { stats.skipped++; return; }

    for (const entry of entries) {
      if (stats.files >= maxFiles || closed) break;
      const full = path.join(dir, entry.name);
      if (SCAN_BLOCKED.some(b => full === b || full.startsWith(b + '/'))) continue;

      if (entry.isDirectory()) {
        stats.dirs++;
        send('dir', {path: full, depth});
        await scan(full, depth + 1);
      } else if (entry.isFile() || entry.isSymbolicLink()) {
        let size = 0, mtime = null;
        try { const st = await fs.promises.stat(full); size = st.size; mtime = st.mtime.toISOString(); }
        catch { stats.skipped++; continue; }

        stats.files++;
        stats.bytes += size;
        const ext = path.extname(entry.name).toLowerCase() || '(none)';
        stats.extCounts[ext] = (stats.extCounts[ext] || 0) + 1;
        stats.sizeBuckets[bucket(size)]++;

        // Track top 10 largest and 5 newest
        const rec = {path: full, size, mtime, ext};
        stats.largest = [...stats.largest, rec].sort((a,b) => b.size-a.size).slice(0, 10);
        stats.newest = [...stats.newest, rec].sort((a,b) => (b.mtime||'') > (a.mtime||'') ? 1 : -1).slice(0, 5);

        send('file', {path: full, size, ext, mtime});

        if (stats.files % 200 === 0) {
          send('progress', {files: stats.files, dirs: stats.dirs, bytes: stats.bytes, duration_ms: Date.now() - stats.startMs});
        }
      }
    }
  }

  send('start', {path: scanPath, time: new Date().toISOString(), limit: maxFiles, depth: maxDepth});

  scan(scanPath, 0).then(() => {
    // Sort ext_counts by frequency
    const extSorted = Object.entries(stats.extCounts).sort(([,a],[,b]) => b-a).slice(0, 20);
    send('done', {
      files: stats.files, dirs: stats.dirs, bytes: stats.bytes, skipped: stats.skipped,
      duration_ms: Date.now() - stats.startMs,
      ext_counts: Object.fromEntries(extSorted),
      size_buckets: stats.sizeBuckets,
      largest: stats.largest,
      newest: stats.newest,
    });
    if (!closed) res.end();
  }).catch(err => {
    send('error', {message: err.message});
    if (!closed) res.end();
  });
}

const server = http.createServer((req,res) => {
  if (shuttingDown) return res.writeHead(503).end('shutting down');
  const HTML_HEADERS = {'content-type':'text/html; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff','content-security-policy':"default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'"};
  if (req.method === 'GET' && (req.url === '/' || req.url === '/files')) return res.writeHead(200, HTML_HEADERS).end(fs.readFileSync(path.join(__dirname,'public/files.html')));
  if (req.method === 'GET' && req.url === '/dashboard') return res.writeHead(200, HTML_HEADERS).end(fs.readFileSync(path.join(__dirname,'public/dashboard.html')));
  if (req.method === 'GET' && req.url.startsWith('/api/v1/files/scan')) {
    const identity = authenticate(req);
    if (!identity) return res.writeHead(401, {'www-authenticate': 'Bearer'}).end('unauthorized');
    return handleFilesScan(req, res, identity);
  }
  if (req.method === 'GET' && req.url === '/api/v1/analysis/events') {
    const identity = authenticate(req);
    if (!identity) return res.writeHead(401, {'www-authenticate': 'Bearer'}).end('unauthorized');
    return handleAnalysisEvents(req, res);
  }
  if (req.method === 'POST' && req.url === '/api/v1/files/analyze') {
    const identity = authenticate(req);
    if (!identity) { req.resume(); return res.writeHead(401, {'www-authenticate': 'Bearer'}).end('unauthorized'); }
    return handleFilesAnalyze(req, res, identity);
  }
  if (req.method === 'GET' && req.url === '/healthz') return submit(res, '{"id":"healthz","method":"health.check","params":{}}');
  if (req.method === 'POST' && (req.url === '/api/v1/decisions/approve' || req.url === '/api/v1/decisions/reject')) {
    // Staged endpoint: service authentication does not confer human identity.
    // No request body, database operation or user-provided actor is used.
    const identity=authenticate(req); req.resume();
    if (!identity) return res.writeHead(401, {'www-authenticate':'Bearer'}).end('unauthorized');
    return res.writeHead(503).end('human review is disabled');
  }
  if (req.method === 'POST' && req.url === '/api/v1/neurx/completions') {
    const identity = authenticate(req);
    if (!identity) { req.resume(); return res.writeHead(401, {'www-authenticate': 'Bearer'}).end('unauthorized'); }
    if (!authorize(identity,'health.check')) { req.resume(); return res.writeHead(403).end('forbidden'); }
    return handleNeurxInference(req, res, identity);
  }
  if (req.method === 'POST' && req.url === '/api/v1/decisions/evidence') {
    const identity=authenticate(req);
    if(!identity){req.resume();return res.writeHead(401,{'www-authenticate':'Bearer'}).end('unauthorized')}
    if(!authorize(identity,'decisions.analyze')){req.resume();return res.writeHead(403).end('forbidden')}
    return handleEvidence(req,res,identity);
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
      if (method==='decisions.history') {
        if (Object.hasOwn(request,'_wise_principal')) return res.writeHead(400).end('invalid request');
        request._wise_principal=identity.id;
        body=JSON.stringify(request);
        if (Buffer.byteLength(body)>8192) return res.writeHead(413).end('request too large');
      }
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
