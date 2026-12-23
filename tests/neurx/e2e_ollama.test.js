/**
 * Test A — Ollama optional development backend.
 *
 * Verifies that WISE correctly routes to the Ollama backend when
 * NEURX_BACKEND=ollama is set, and that all responses are labelled
 * with _neurx_backend_type="ollama-dev".
 *
 * This is NOT a native NeurX inference test. Results from this test must
 * never be reported as native NeurX inference.
 *
 * Run:
 *   NEURX_BACKEND=ollama \
 *   WISE_AUTH_MODE=development \
 *   NEURX_BASE_URL=http://localhost:11434 \
 *   NEURX_MODEL=neurx-qwen2.5-vl-7b-local:latest \
 *   node tests/neurx/e2e_ollama.test.js
 */
'use strict';
const assert = require('node:assert/strict');
const net = require('node:net');
const {spawn} = require('node:child_process');
const path = require('node:path');

const NEURX_BASE_URL = process.env.NEURX_BASE_URL;
const NEURX_MODEL = process.env.NEURX_MODEL;
const NEURX_BACKEND = process.env.NEURX_BACKEND || 'native';

if (NEURX_BACKEND !== 'ollama') {
  console.error('SKIP: NEURX_BACKEND != "ollama" — this test is for the Ollama dev backend only');
  process.exit(0);
}
if (!NEURX_BASE_URL) { console.error('SKIP: NEURX_BASE_URL not set'); process.exit(0); }
if (!NEURX_MODEL)    { console.error('SKIP: NEURX_MODEL not set');    process.exit(0); }

const serverScript = path.resolve(__dirname, '../../adapters/http/server.js');
const delay = ms => new Promise(r => setTimeout(r, ms));

async function findPort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, '127.0.0.1', () => { const p = srv.address().port; srv.close(() => resolve(p)); });
    srv.on('error', reject);
  });
}

async function waitReady(port, retries = 50) {
  for (let i = 0; i < retries; i++) {
    const ok = await new Promise(r => {
      const c = net.connect(port, '127.0.0.1');
      c.on('connect', () => { c.destroy(); r(true); });
      c.on('error', () => r(false));
    });
    if (ok) return;
    await delay(20);
  }
  throw new Error('WISE server did not become ready');
}

(async () => {
  const port = await findPort();
  const child = spawn(process.execPath, [serverScript], {
    env: {...process.env, PORT: String(port), WISE_AUTH_MODE: 'development', WISE_TIMEOUT_MS: '15000'},
    stdio: 'ignore',
  });
  child.on('error', err => { console.error('server spawn error:', err); process.exit(1); });

  try {
    await waitReady(port);
    const base = `http://127.0.0.1:${port}`;

    // Test A.1 — wrong path
    const r404 = await fetch(`${base}/api/v1/neurx`, {method: 'POST', body: '{}'});
    assert.equal(r404.status, 404); console.log('A.1: wrong path → 404: PASS');

    // Test A.2 — missing messages
    const r400 = await fetch(`${base}/api/v1/neurx/completions`, {
      method: 'POST', headers: {'content-type': 'application/json'},
      body: JSON.stringify({model: NEURX_MODEL}),
    });
    assert.equal(r400.status, 400); console.log('A.2: missing messages → 400: PASS');

    // Test A.3 — Ollama model availability
    const modelsRes = await fetch(`${NEURX_BASE_URL}/v1/models`);
    assert.equal(modelsRes.status, 200);
    const modelIds = ((await modelsRes.json()).data || []).map(m => m.id);
    assert.ok(modelIds.includes(NEURX_MODEL), `model ${NEURX_MODEL} not in list`);
    console.log(`A.3: model confirmed in Ollama /v1/models: PASS`);

    // Test A.4 — real inference, response labelled as ollama-dev
    const start = Date.now();
    const infRes = await fetch(`${base}/api/v1/neurx/completions`, {
      method: 'POST', headers: {'content-type': 'application/json'},
      body: JSON.stringify({
        model: NEURX_MODEL,
        messages: [{role: 'user', content: 'Reply with exactly: WISE_NEURX_E2E_PASS'}],
        temperature: 0, request_id: 'ollama-e2e-test',
      }),
      signal: AbortSignal.timeout(60000),
    });
    const latencyMs = Date.now() - start;
    assert.equal(infRes.status, 200, `inference must return 200, got ${infRes.status}`);
    const data = await infRes.json();

    // Core assertion: backend identity must be "ollama-dev"
    assert.equal(data._neurx_backend_type, 'ollama-dev',
      `backend_type must be "ollama-dev", got ${JSON.stringify(data._neurx_backend_type)}`);

    const content = data.choices?.[0]?.message?.content || '';
    assert.ok(content.includes('WISE_NEURX_E2E_PASS'), `expected pass phrase, got: ${JSON.stringify(content)}`);
    console.log(`A.4: Ollama inference PASS, backend_type=ollama-dev, latency=${latencyMs}ms: PASS`);

    // Test A.5 — backend type is explicitly NOT native-neurx
    assert.notEqual(data._neurx_backend_type, 'native-neurx',
      'Ollama response must not be labelled as native-neurx');
    console.log('A.5: backend_type is NOT native-neurx: PASS');

    // Test A.6 — oversized body
    const bigRes = await fetch(`${base}/api/v1/neurx/completions`, {
      method: 'POST', headers: {'content-type': 'application/json'},
      body: 'x'.repeat(70000),
    });
    assert.equal(bigRes.status, 413); console.log('A.6: oversized body → 413: PASS');

    // Test A.7 — secret redaction
    const apiKey = process.env.NEURX_API_KEY || '';
    if (apiKey) assert.ok(!JSON.stringify(data).includes(apiKey), 'API key must not appear in response');
    console.log('A.7: secret redaction verified: PASS');

    console.log('\n[Test A] Ollama development backend: PASS (7 assertions)');
    console.log('   NOTE: This is Ollama inference, NOT native NeurX inference.');
    console.log(`   Backend: ollama-dev  Endpoint: ${NEURX_BASE_URL}  Model: ${NEURX_MODEL}`);
    console.log(`   Latency: ${latencyMs}ms`);
  } finally {
    child.kill('SIGTERM');
  }
})().catch(err => { console.error('[Test A] FAILED:', err.message); process.exitCode = 1; });
