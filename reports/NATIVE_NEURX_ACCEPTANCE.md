# NATIVE_NEURX_ACCEPTANCE

**Date:** 2026-12-23  
**Workspace:** `/app/shuwen/wise`

---

## Summary

| Test | Backend | Status | Evidence |
|------|---------|--------|---------|
| A — Ollama development backend | `ollama-dev` | ✅ PASS | Real Ollama inference |
| B — Native NeurX protocol | `native-neurx` (fake) | ✅ PASS | Protocol validated, no model |
| C — Qwen3.6-35B-A3B real inference | `native-neurx` (real) | ⏳ PENDING | neurx_serve not running |

A native NeurX PASS for Test C requires `neurx_serve` with the Qwen3.6-35B-A3B model running.

---

## Test A — Ollama Development Backend

### Purpose
Verify WISE correctly labels Ollama responses as `ollama-dev` and that they are never reported as native NeurX.

### Command
```bash
cd /app/shuwen/wise
NEURX_BACKEND=ollama \
WISE_AUTH_MODE=development \
NEURX_BASE_URL=http://localhost:11434 \
NEURX_MODEL=neurx-qwen2.5-vl-7b-local:latest \
node tests/neurx/e2e_ollama.test.js
```

### Output
```
A.1: wrong path → 404: PASS
A.2: missing messages → 400: PASS
A.3: model confirmed in Ollama /v1/models: PASS
A.4: Ollama inference PASS, backend_type=ollama-dev, latency=27848ms: PASS
A.5: backend_type is NOT native-neurx: PASS
A.6: oversized body → 413: PASS
A.7: secret redaction verified: PASS

[Test A] Ollama development backend: PASS (7 assertions)
   NOTE: This is Ollama inference, NOT native NeurX inference.
   Backend: ollama-dev  Endpoint: http://localhost:11434  Model: neurx-qwen2.5-vl-7b-local:latest
   Latency: 27848ms
```

### Exit code: 0

**Result: PASS**  
**Declared backend:** `ollama-dev`  
**NOT reported as native NeurX inference.**

---

## Test B — Native NeurX Protocol

### Purpose
Verify the WISE → native NeurX integration path end-to-end using the `openai_gateway_fake_backend` binary (native NeurX HTTP protocol without real model).

Tests:
- WISE correctly routes to `native-neurx` client
- Authorization header sent
- X-NeurX-Request-ID propagated
- Backend identity `native-neurx` in every response
- No silent fallback to Ollama when backend is down
- API key required (fail closed → 503)
- SSE streaming protocol
- Native NeurX model format (`owned_by: neurx`)

### Command
```bash
cd /app/shuwen/wise
WISE_AUTH_MODE=development \
node tests/neurx/e2e_native_protocol.test.js
```

### Output
```
B.1: native NeurX /health → healthy: PASS
B.2: native /v1/models → owned_by=neurx: PASS
B.3: WISE routes to native-neurx backend: PASS
B.4: response NOT labelled ollama-dev: PASS
B.5: OpenAI-compatible response structure: PASS
B.6: X-NeurX-Request-ID propagated: PASS
B.7: latency tracking present: PASS
B.8: native NeurX SSE streaming protocol validated: PASS
B.9: no silent fallback to Ollama when native backend fails: PASS
B.10: missing NEURX_API_KEY → 503 (fail closed): PASS

[Test B] Native NeurX protocol: PASS (10 assertions)
   Backend: native-neurx (fake backend — protocol only, no real model)
```

### Exit code: 0

**Result: PASS**  
**Declared backend:** `native-neurx`  
**Fake backend used** — protocol correctness validated; no real model inference.

---

## Test C — Qwen3.6-35B-A3B Real Inference

### Status: ⏳ PENDING

**Reason:** `neurx_serve` is not currently running. The 75 GB model load requires explicit operator authorization and ~51 s startup time on the RTX 4060 Ti.

### Output
```
[Test C] PENDING: neurx_serve not reachable at http://127.0.0.1:18973 — is it running?
   Start neurx_serve with the Qwen3.6-35B-A3B model, then re-run this test.
```

### What Test C validates (when neurx_serve is running)

| Check | Assertion |
|-------|-----------|
| C.1 | Wrong API key → 401 from native NeurX |
| C.2 | Model `neurx-qwen3.6-35b-a3b` confirmed with `owned_by=neurx` |
| C.3 | Real inference: `WISE_NEURX_E2E_PASS` received from Qwen3.6 |
| C.4 | Response ID format: `chatcmpl-neurx-N` |
| C.5 | TTFT, decode throughput from `/metrics` |
| C.6 | GPU memory usage reported |
| C.7 | Secret redaction (API key not in response) |
| C.8 | Tenant isolation field present |

### To run Test C

```bash
# Step 1: Start native NeurX server
export NEURX_API_KEY=<your-secret>
/app/shuwen/neurx/artifact/build/serving_native/neurx_serve \
  --model /app/shuwen/model/Qwen3.6-35B-A3B \
  --served-model-name neurx-qwen3.6-35b-a3b \
  --host 127.0.0.1 --port 18973 \
  --max-concurrency 1

# Step 2: Wait for model to be ready
curl -s -H "Authorization: Bearer $NEURX_API_KEY" http://127.0.0.1:18973/ready

# Step 3: Run test
cd /app/shuwen/wise
NEURX_BACKEND=native \
NEURX_BASE_URL=http://127.0.0.1:18973 \
NEURX_API_KEY=$NEURX_API_KEY \
NEURX_MODEL=neurx-qwen3.6-35b-a3b \
WISE_AUTH_MODE=development \
node tests/neurx/e2e_qwen36.test.js
```

---

## Existing Regression Tests

All pre-existing WISE tests continued to pass after the architecture correction:

```
runtime NDJSON: PASS
malformed and size recovery: PASS
invalid UTF-8 rejection: PASS
HTTP IPC and process failure: PASS
authentication, expiry, tenant, roles and rotation: PASS
active and queued timeout: PASS
queue saturation and recovery: PASS
10 concurrent HTTP clients: PASS
50 concurrent HTTP clients: PASS
100 concurrent HTTP clients: PASS
cancellation, repeated timeout, body limit and shutdown: PASS
```

---

## Backend Identity Guarantee

Every WISE inference response includes `_neurx_backend_type` with one of:

| Value | Meaning |
|-------|---------|
| `"native-neurx"` | Inference from the native NeurX server (`neurx_serve`) |
| `"ollama-dev"` | Inference from Ollama (development only; never production) |

This field is set by the respective client module and cannot be spoofed across backends. The WISE HTTP layer passes it through without modification. Test A and B both assert the correct value.

---

## Real vs Mock Declaration

| Test | Inference type |
|------|---------------|
| Test A | **Real inference** — Ollama serving a genuine 8.3B neural network |
| Test B | **Protocol test** — fake backend stub; no model weights loaded |
| Test C | **Real inference** — native NeurX + Qwen3.6-35B-A3B; PENDING until server starts |

**No mock results are reported as real native NeurX inference.**

---

## Source Files Changed in This Correction

| File | Change |
|------|--------|
| [`adapters/neurx/native_client.js`](/app/shuwen/wise/adapters/neurx/native_client.js) | **Created** — native NeurX HTTP client |
| [`adapters/neurx/ollama_client.js`](/app/shuwen/wise/adapters/neurx/ollama_client.js) | **Created** (renamed from `client.js`) — Ollama dev backend |
| [`adapters/neurx/backend.js`](/app/shuwen/wise/adapters/neurx/backend.js) | **Created** — backend factory, no silent fallback |
| [`adapters/http/server.js`](/app/shuwen/wise/adapters/http/server.js) | **Modified** — uses `backend.js`, fail-closed construction |
| [`tests/neurx/e2e_ollama.test.js`](/app/shuwen/wise/tests/neurx/e2e_ollama.test.js) | **Created** (renamed from `e2e.test.js`) — Test A |
| [`tests/neurx/e2e_native_protocol.test.js`](/app/shuwen/wise/tests/neurx/e2e_native_protocol.test.js) | **Created** — Test B |
| [`tests/neurx/e2e_qwen36.test.js`](/app/shuwen/wise/tests/neurx/e2e_qwen36.test.js) | **Created** — Test C |
| [`reports/ARCHITECTURE_CORRECTION.md`](/app/shuwen/wise/reports/ARCHITECTURE_CORRECTION.md) | **Created** |
| [`reports/NATIVE_NEURX_BACKEND_IMPLEMENTATION.md`](/app/shuwen/wise/reports/NATIVE_NEURX_BACKEND_IMPLEMENTATION.md) | **Created** |
