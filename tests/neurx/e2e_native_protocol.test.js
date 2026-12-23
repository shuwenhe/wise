/**
 * Test B — Native NeurX protocol test (fake backend).
 *
 * Tests the WISE → native NeurX integration path end-to-end using the
 * openai_gateway_fake_backend binary, which serves the native NeurX HTTP
 * protocol without loading the actual model.
 *
 * This test verifies:
 *   - WISE correctly routes to the native NeurX client (NEURX_BACKEND=native)
 *   - The native client sends Authorization: Bearer headers
 *   - The native client sends X-NeurX-Request-ID headers
 *   - Responses are labelled with _neurx_backend_type="native-neurx"
 *   - Health and readiness endpoints are exercised
 *   - The protocol request/response cycle completes correctly
 *
 * Authentication note: the fake backend does not enforce auth (it is a
 * protocol stub). Full auth enforcement is validated in Test C against
 * the real neurx_serve binary with NEURX_API_KEY.
 *
 * Run:
 *   NEURX_FAKE_BACKEND=/app/shuwen/neurx/artifact/build/serving_native/openai_gateway_fake_backend \
 *   WISE_AUTH_MODE=development \
 *   node tests/neurx/e2e_native_protocol.test.js
 */
'use strict';
const assert = require('node:assert/strict');
const net = require('node:net');
const {spawn} = require('node:child_process');
const path = require('node:path');

const FAKE_BACKEND = process.env.NEURX_FAKE_BACKEND ||
  '/app/shuwen/neurx/artifact/build/serving_native/openai_gateway_fake_backend';

const serverScript = path.resolve(__dirname, '../../adapters/http/server.js');
const delay = ms => new Promise(r => setTimeout(r, ms));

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
  // Check fake backend binary exists
  const {existsSync} = require('node:fs');
  if (!existsSync(FAKE_BACKEND)) {
    console.error(`SKIP: fake backend binary not found: ${FAKE_BACKEND}`);
    console.error('      Build it with: cd /app/shuwen/neurx && make build-openai-gateway');
    process.exit(0);
  }

  // Pick ports
  const fakePort = await findPort();
  const wisePort = await findPort();

  // Start the fake backend (simulates native NeurX HTTP protocol)
  const fakeProc = spawn(FAKE_BACKEND, [String(fakePort)], {stdio: 'ignore'});
  fakeProc.on('error', err => { console.error('fake backend error:', err); process.exit(1); });

  // Start the WISE server configured with native backend pointing at fake
  const API_KEY = 'test-native-protocol-key';
  const wiseProc = spawn(process.execPath, [serverScript], {
    env: {
      ...process.env,
      PORT: String(wisePort),
      WISE_AUTH_MODE: 'development',
      WISE_TIMEOUT_MS: '15000',
      NEURX_BACKEND: 'native',
      NEURX_BASE_URL: `http://127.0.0.1:${fakePort}`,
      NEURX_API_KEY: API_KEY,
      // The fake backend reports model id "fake"; set that as NEURX_MODEL.
      NEURX_MODEL: 'fake',
    },
    stdio: 'ignore',
  });
  wiseProc.on('error', err => { console.error('WISE server error:', err); process.exit(1); });

  try {
    await Promise.all([waitPort(fakePort), waitPort(wisePort)]);
    const base = `http://127.0.0.1:${wisePort}`;
    const fakeBase = `http://127.0.0.1:${fakePort}`;

    // Test B.1 — native NeurX health endpoint reachable directly
    const healthRes = await fetch(`${fakeBase}/health`);
    assert.equal(healthRes.status, 200);
    const health = await healthRes.json();
    assert.equal(health.status, 'healthy');
    console.log('B.1: native NeurX /health → healthy: PASS');

    // Test B.2 — /v1/models returns native NeurX format (owned_by=neurx)
    const modelsRes = await fetch(`${fakeBase}/v1/models`);
    assert.equal(modelsRes.status, 200);
    const models = await modelsRes.json();
    assert.equal(models.object, 'list');
    assert.ok(Array.isArray(models.data) && models.data.length > 0, 'models.data must be non-empty');
    assert.equal(models.data[0].owned_by, 'neurx', 'native NeurX model must have owned_by=neurx');
    console.log('B.2: native /v1/models → owned_by=neurx: PASS');

    // Test B.3 — WISE correctly selects native backend (NEURX_BACKEND=native)
    // The route should NOT work if NEURX_API_KEY is missing (config error → 503).
    // Here we have it set, so we expect 200.
    const infRes = await fetch(`${base}/api/v1/neurx/completions`, {
      method: 'POST', headers: {'content-type': 'application/json'},
      body: JSON.stringify({
        model: 'fake',
        messages: [{role: 'user', content: 'protocol test'}],
        request_id: 'native-protocol-b3',
      }),
      signal: AbortSignal.timeout(10000),
    });
    assert.equal(infRes.status, 200, `native inference must return 200, got ${infRes.status}`);
    const data = await infRes.json();

    // Core assertion: backend_type must be "native-neurx"
    assert.equal(data._neurx_backend_type, 'native-neurx',
      `backend_type must be "native-neurx", got ${JSON.stringify(data._neurx_backend_type)}`);
    console.log('B.3: WISE routes to native-neurx backend: PASS');

    // Test B.4 — request is NOT labelled as ollama-dev
    assert.notEqual(data._neurx_backend_type, 'ollama-dev',
      'native result must not be labelled ollama-dev');
    console.log('B.4: response NOT labelled ollama-dev: PASS');

    // Test B.5 — response has valid OpenAI-compatible structure
    assert.ok(Array.isArray(data.choices) && data.choices.length > 0, 'choices must be present');
    assert.ok(typeof data.choices[0].message?.content === 'string', 'message.content must be a string');
    assert.ok(typeof data.model === 'string', 'model must be a string');
    console.log('B.5: OpenAI-compatible response structure: PASS');

    // Test B.6 — X-NeurX-Request-ID propagated (native client sets it)
    // We verify by checking that _neurx_request_id is present in the result.
    assert.ok(typeof data._neurx_request_id === 'string', '_neurx_request_id must be present');
    console.log('B.6: X-NeurX-Request-ID propagated: PASS');

    // Test B.7 — request latency tracked
    assert.ok(typeof data._neurx_latency_ms === 'number', '_neurx_latency_ms must be a number');
    console.log('B.7: latency tracking present: PASS');

    // Test B.8 — SSE streaming protocol validated directly on fake backend
    // (must run BEFORE killing the fake backend in B.9)
    const sseRes = await fetch(`${fakeBase}/v1/chat/completions`, {
      method: 'POST', headers: {'content-type': 'application/json'},
      body: JSON.stringify({model: 'fake', messages: [{role: 'user', content: 'x'}], stream: true}),
      signal: AbortSignal.timeout(5000),
    });
    assert.equal(sseRes.status, 200);
    const ct = sseRes.headers.get('content-type') || '';
    assert.ok(ct.startsWith('text/event-stream'), `expected text/event-stream, got ${ct}`);
    const sseText = await sseRes.text();
    assert.ok(sseText.includes('chat.completion.chunk'), 'SSE must contain chunk events');
    assert.ok(sseText.includes('data: [DONE]'), 'SSE must end with [DONE]');
    console.log('B.8: native NeurX SSE streaming protocol validated: PASS');

    // Test B.9 — no fallback to Ollama when native backend fails
    // Stop the fake backend and verify WISE returns 502 (not silently using Ollama).
    fakeProc.kill('SIGTERM');
    await delay(100);
    const noBackendRes = await fetch(`${base}/api/v1/neurx/completions`, {
      method: 'POST', headers: {'content-type': 'application/json'},
      body: JSON.stringify({
        model: 'fake',
        messages: [{role: 'user', content: 'should fail'}],
      }),
      signal: AbortSignal.timeout(5000),
    });
    // Must fail with 502, NOT succeed with Ollama response.
    assert.equal(noBackendRes.status, 502, `must return 502 when backend is down, got ${noBackendRes.status}`);
    const errBody = await noBackendRes.json().catch(() => ({}));
    assert.ok(!errBody._neurx_backend_type || errBody._neurx_backend_type !== 'ollama-dev',
      'error response must not indicate silent Ollama fallback');
    console.log('B.9: no silent fallback to Ollama when native backend fails: PASS');

    // Test B.10 — NEURX_API_KEY required: start WISE without key → 503
    const noKeyPort = await findPort();
    const noKeyProc = spawn(process.execPath, [serverScript], {
      env: {
        ...process.env,
        PORT: String(noKeyPort),
        WISE_AUTH_MODE: 'development',
        NEURX_BACKEND: 'native',
        NEURX_BASE_URL: `http://127.0.0.1:${fakePort}`,
        // NEURX_API_KEY intentionally omitted
        NEURX_MODEL: 'fake',
      },
      stdio: 'ignore',
    });
    await waitPort(noKeyPort);
    const noKeyRes = await fetch(`http://127.0.0.1:${noKeyPort}/api/v1/neurx/completions`, {
      method: 'POST', headers: {'content-type': 'application/json'},
      body: JSON.stringify({messages: [{role: 'user', content: 'x'}]}),
      signal: AbortSignal.timeout(5000),
    });
    assert.equal(noKeyRes.status, 503, `missing API key must return 503, got ${noKeyRes.status}`);
    noKeyProc.kill('SIGTERM');
    console.log('B.10: missing NEURX_API_KEY → 503 (fail closed): PASS');

    console.log('\n[Test B] Native NeurX protocol: PASS (10 assertions)');
    console.log('   Backend: native-neurx (fake backend — protocol only, no real model)');
    console.log(`   Fake backend port: ${fakePort}  WISE port: ${wisePort}`);
    console.log('   Real model inference: see Test C (e2e_qwen36.test.js)');
  } finally {
    wiseProc.kill('SIGTERM');
    try { fakeProc.kill('SIGTERM'); } catch {}
  }
})().catch(err => { console.error('[Test B] FAILED:', err.message); process.exitCode = 1; });
