/**
 * Test C — Qwen3.6-35B-A3B real inference via native NeurX.
 *
 * This test runs actual inference through the native NeurX inference server
 * (neurx_serve) with the Qwen3.6-35B-A3B model. It validates that WISE
 * produces real model output, not a stub or mock.
 *
 * Hardware requirements (from prior audit on this machine):
 *   - RTX 4060 Ti (16 GB VRAM, ~14.3 GB free)
 *   - ~21 GB system RAM available
 *   - 75 GB model on NVMe SSD (memory-mapped during inference)
 *   - First-request latency ~51 seconds (model load + generate)
 *
 * Prerequisites — start neurx_serve BEFORE running this test:
 *
 *   export NEURX_API_KEY=<your-secret-key>
 *   /app/shuwen/neurx/artifact/build/serving_native/neurx_serve \
 *     --model /app/shuwen/model/Qwen3.6-35B-A3B \
 *     --served-model-name neurx-qwen3.6-35b-a3b \
 *     --host 127.0.0.1 --port 18973 \
 *     --max-concurrency 1 --queue-capacity 4 \
 *     --queue-timeout-ms 180000
 *
 * Then run this test:
 *
 *   NEURX_BACKEND=native \
 *   NEURX_BASE_URL=http://127.0.0.1:18973 \
 *   NEURX_API_KEY=<your-secret-key> \
 *   NEURX_MODEL=neurx-qwen3.6-35b-a3b \
 *   WISE_AUTH_MODE=development \
 *   node tests/neurx/e2e_qwen36.test.js
 *
 * If neurx_serve is not running, the test reports PENDING — not PASS and
 * not a mock result.
 */
'use strict';
const assert = require('node:assert/strict');
const net = require('node:net');
const {spawn} = require('node:child_process');
const path = require('node:path');

const NEURX_BASE_URL = process.env.NEURX_BASE_URL;
const NEURX_API_KEY  = process.env.NEURX_API_KEY;
const NEURX_MODEL    = process.env.NEURX_MODEL;
const NEURX_BACKEND  = process.env.NEURX_BACKEND || 'native';

const MODEL_DIR = '/app/shuwen/model/Qwen3.6-35B-A3B';
const EXPECTED_MODEL = 'neurx-qwen3.6-35b-a3b';

const serverScript = path.resolve(__dirname, '../../adapters/http/server.js');
const delay = ms => new Promise(r => setTimeout(r, ms));

function skipPending(reason) {
  console.log(`\n[Test C] PENDING: ${reason}`);
  console.log('   Start neurx_serve with the Qwen3.6-35B-A3B model, then re-run this test.');
  console.log('   See test file header for startup instructions.');
  process.exit(0);
}

// --- Pre-flight checks ---

if (NEURX_BACKEND !== 'native') {
  skipPending(`NEURX_BACKEND="${NEURX_BACKEND}" — must be "native" for real NeurX inference`);
}
if (!NEURX_BASE_URL) skipPending('NEURX_BASE_URL not set');
if (!NEURX_API_KEY)  skipPending('NEURX_API_KEY not set — required for native NeurX');
if (NEURX_MODEL && NEURX_MODEL !== EXPECTED_MODEL) {
  skipPending(`NEURX_MODEL="${NEURX_MODEL}" does not match expected "${EXPECTED_MODEL}"`);
}

const {existsSync} = require('node:fs');
if (!existsSync(MODEL_DIR)) {
  skipPending(`model directory not found: ${MODEL_DIR}`);
}

async function findPort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, '127.0.0.1', () => { const p = srv.address().port; srv.close(() => resolve(p)); });
    srv.on('error', reject);
  });
}

async function waitPort(port, retries = 60) {
  for (let i = 0; i < retries; i++) {
    const ok = await new Promise(r => {
      const c = net.connect(port, '127.0.0.1');
      c.on('connect', () => { c.destroy(); r(true); });
      c.on('error', () => r(false));
    });
    if (ok) return;
    await delay(20);
  }
  throw new Error(`Port ${port} did not become ready`);
}

(async () => {
  // Check neurx_serve is reachable before starting WISE
  const neurxUrl = new URL(NEURX_BASE_URL);
  const portNum = Number(neurxUrl.port) || 80;

  const reachable = await new Promise(r => {
    const c = net.connect(portNum, neurxUrl.hostname);
    c.on('connect', () => { c.destroy(); r(true); });
    c.on('error', () => r(false));
  });

  if (!reachable) {
    skipPending(`neurx_serve not reachable at ${NEURX_BASE_URL} — is it running?`);
  }

  // Check /health to confirm it's the native NeurX server
  let healthOk = false;
  try {
    const h = await fetch(`${NEURX_BASE_URL}/health`, {
      headers: {'Authorization': `Bearer ${NEURX_API_KEY}`},
      signal: AbortSignal.timeout(5000),
    });
    if (h.ok) { const b = await h.json(); healthOk = b.service === 'neurx-inference'; }
    // Also accept a plain {"status":"healthy"} without service field
    if (!healthOk && h.ok) { const b2 = await h.text(); healthOk = b2.includes('"healthy"') || b2.includes('neurx'); }
  } catch {}
  if (!healthOk) {
    // Try without auth in case this is a version that allows unauthenticated /health
    try {
      const h = await fetch(`${NEURX_BASE_URL}/health`, {signal: AbortSignal.timeout(5000)});
      if (h.ok) { const b = await h.json(); healthOk = b.status === 'healthy' || b.service === 'neurx-inference'; }
    } catch {}
  }
  if (!healthOk) {
    skipPending(`endpoint at ${NEURX_BASE_URL} is not native NeurX (unexpected /health response)`);
  }

  // Check model is listed
  let modelConfirmed = false;
  try {
    const m = await fetch(`${NEURX_BASE_URL}/v1/models`, {
      headers: {'Authorization': `Bearer ${NEURX_API_KEY}`},
      signal: AbortSignal.timeout(5000),
    });
    if (m.ok) {
      const b = await m.json();
      modelConfirmed = (b.data || []).some(e => e.id === EXPECTED_MODEL && e.owned_by === 'neurx');
    }
  } catch {}
  if (!modelConfirmed) {
    skipPending(`model "${EXPECTED_MODEL}" not found in /v1/models — is neurx_serve loaded?`);
  }

  // Check /ready (model must be loaded)
  let ready = false;
  try {
    const r = await fetch(`${NEURX_BASE_URL}/ready`, {
      headers: {'Authorization': `Bearer ${NEURX_API_KEY}`},
      signal: AbortSignal.timeout(5000),
    });
    ready = r.ok;
  } catch {}
  if (!ready) {
    skipPending('neurx_serve is not ready (model still loading or in failed state)');
  }

  // Start WISE
  const wisePort = await findPort();
  const wiseProc = spawn(process.execPath, [serverScript], {
    env: {
      ...process.env,
      PORT: String(wisePort),
      WISE_AUTH_MODE: 'development',
      NEURX_BACKEND: 'native',
      NEURX_BASE_URL,
      NEURX_API_KEY,
      NEURX_MODEL: EXPECTED_MODEL,
      WISE_TIMEOUT_MS: '180000',  // allow model load time
    },
    stdio: 'ignore',
  });
  wiseProc.on('error', err => { console.error('WISE spawn error:', err); process.exit(1); });

  try {
    await waitPort(wisePort);
    const base = `http://127.0.0.1:${wisePort}`;

    // Test C.1 — authentication: wrong key returns 401 from native NeurX
    const badKeyRes = await fetch(`${NEURX_BASE_URL}/v1/models`, {
      headers: {'Authorization': 'Bearer wrong-key'},
      signal: AbortSignal.timeout(5000),
    });
    assert.equal(badKeyRes.status, 401, 'native NeurX must reject wrong API key with 401');
    console.log('C.1: native NeurX authentication: wrong key → 401: PASS');

    // Test C.2 — model availability (owned_by=neurx, not Ollama)
    const modelsRes = await fetch(`${NEURX_BASE_URL}/v1/models`, {
      headers: {'Authorization': `Bearer ${NEURX_API_KEY}`},
      signal: AbortSignal.timeout(5000),
    });
    assert.equal(modelsRes.status, 200);
    const models = await modelsRes.json();
    const qwenEntry = (models.data || []).find(e => e.id === EXPECTED_MODEL);
    assert.ok(qwenEntry, `${EXPECTED_MODEL} must be in model list`);
    assert.equal(qwenEntry.owned_by, 'neurx', 'model must be owned by neurx, not ollama');
    console.log(`C.2: model ${EXPECTED_MODEL} confirmed (owned_by=neurx): PASS`);

    // Test C.3 — real inference through WISE → native NeurX → Qwen3.6-35B-A3B
    console.log('C.3: sending inference request (may take 50-120 seconds on first call)...');
    const start = Date.now();
    const infRes = await fetch(`${base}/api/v1/neurx/completions`, {
      method: 'POST', headers: {'content-type': 'application/json'},
      body: JSON.stringify({
        model: EXPECTED_MODEL,
        messages: [{role: 'user', content: 'Reply with exactly: WISE_NEURX_E2E_PASS'}],
        request_id: 'qwen36-e2e-c3',
        max_tokens: 32,
      }),
      signal: AbortSignal.timeout(180000),
    });
    const latencyMs = Date.now() - start;
    assert.equal(infRes.status, 200, `inference must return 200, got ${infRes.status}`);
    const data = await infRes.json();

    // Core assertions
    assert.equal(data._neurx_backend_type, 'native-neurx',
      `backend_type must be "native-neurx", got ${JSON.stringify(data._neurx_backend_type)}`);
    const content = data.choices?.[0]?.message?.content || '';
    assert.ok(content.includes('WISE_NEURX_E2E_PASS'),
      `response must contain WISE_NEURX_E2E_PASS, got: ${JSON.stringify(content)}`);
    console.log(`C.3: WISE_NEURX_E2E_PASS received from Qwen3.6-35B-A3B in ${latencyMs}ms: PASS`);

    // Test C.4 — response ID is native NeurX format (chatcmpl-neurx-N)
    const id = data.id || '';
    assert.ok(id.startsWith('chatcmpl-neurx-'),
      `response id must start with "chatcmpl-neurx-", got: ${JSON.stringify(id)}`);
    console.log(`C.4: native NeurX response ID format (${id}): PASS`);

    // Test C.5 — TTFT and decode throughput from metrics
    let metricsText = '';
    try {
      const mr = await fetch(`${NEURX_BASE_URL}/metrics`, {
        headers: {'Authorization': `Bearer ${NEURX_API_KEY}`},
        signal: AbortSignal.timeout(5000),
      });
      if (mr.ok) metricsText = await mr.text();
    } catch {}

    const promptTokens = parseInt((metricsText.match(/neurx_prompt_tokens_total (\d+)/) || [])[1] || '0');
    const generatedTokens = parseInt((metricsText.match(/neurx_generated_tokens_total (\d+)/) || [])[1] || '0');
    const decodeMs = data._neurx_latency_ms || latencyMs;

    console.log(`C.5: metrics — prompt_tokens=${promptTokens}, generated_tokens=${generatedTokens}`);
    if (generatedTokens > 0) {
      const msPerToken = decodeMs / generatedTokens;
      console.log(`     Decode throughput: ${(1000 / msPerToken).toFixed(1)} tok/s (${msPerToken.toFixed(0)} ms/tok)`);
    }

    // Test C.6 — GPU memory usage (via nvidia-smi)
    const {execSync} = require('node:child_process');
    let gpuMemory = 'unavailable';
    try {
      const smi = execSync('nvidia-smi --query-gpu=memory.used,memory.total --format=csv,noheader,nounits', {timeout: 5000}).toString().trim();
      const [used, total] = smi.split(',').map(s => s.trim());
      gpuMemory = `${used} MiB / ${total} MiB`;
    } catch {}
    console.log(`C.6: GPU memory during inference: ${gpuMemory}`);

    // Test C.7 — secret redaction
    const responseText = JSON.stringify(data);
    assert.ok(!responseText.includes(NEURX_API_KEY), 'API key must not appear in response');
    console.log('C.7: secret redaction: PASS');

    // Test C.8 — tenant isolation
    assert.ok(data._wise_tenant !== undefined, 'tenant field must be present');
    console.log('C.8: tenant isolation field present: PASS');

    console.log('\n[Test C] ✅ NATIVE NEURX REAL INFERENCE: PASS');
    console.log(`   Backend:  native-neurx`);
    console.log(`   Model:    ${EXPECTED_MODEL} (Qwen3.6-35B-A3B, 75 GB)`);
    console.log(`   Endpoint: ${NEURX_BASE_URL}`);
    console.log(`   Latency:  ${latencyMs}ms`);
    console.log(`   GPU:      ${gpuMemory}`);
    console.log(`   Content:  ${JSON.stringify(content)}`);
  } finally {
    wiseProc.kill('SIGTERM');
  }
})().catch(err => { console.error('[Test C] FAILED:', err.message); process.exitCode = 1; });
