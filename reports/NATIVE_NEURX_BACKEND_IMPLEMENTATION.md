# NATIVE_NEURX_BACKEND_IMPLEMENTATION

**Date:** 2026-12-23  
**Workspace:** `/app/shuwen/wise`

---

## Overview

This report documents the implementation of the native NeurX backend adapter for WISE, replacing the previous Ollama-based integration.

---

## 1. Native NeurX Server Inspection

### Binary

```
/app/shuwen/neurx/artifact/build/serving_native/neurx_serve
Size: 2.4 MB (ELF 64-bit, dynamically linked)
Built: 2026-12-20
```

### Source files inspected

| File | Purpose |
|------|---------|
| `src/serving/native/openai_gateway.cpp` (1043 lines) | Full OpenAI gateway implementation |
| `src/serving/native/request_scheduler.h` | Serial admission queue |
| `src/serving/native/request_lifecycle.h` | State machine (AUTHENTICATED→QUEUED→RUNNING→COMPLETED) |
| `src/serving/native/resource_ledger.h` | CUDA allocation authority |
| `src/serving/native/session_health.h` | Model session state machine |
| `src/serving/native/serving_socket.c/h` | Low-level HTTP socket |
| `backend/platform/cuda/qwen35_model_session.h` | Qwen3.6 inference session |
| `test/openai_gateway_fake_backend.cpp` | Protocol stub for testing |

### Authentication implementation (from source)

```cpp
// From openai_gateway.cpp line 547:
const auto auth = request_header(raw, "authorization");
if (auth && auth->compare(0, 7, "Bearer ") == 0) {
  const auto token = auth->substr(7);
  for (const auto& entry : runtime.config.api_keys) {
    if (token.size() == entry.second.size() &&
        CRYPTO_memcmp(token.data(), entry.second.data(), token.size()) == 0)
      owner = entry.first;
  }
}
// Returns 401 if !owner
```

Constant-time comparison via OpenSSL `CRYPTO_memcmp`. Key read from `NEURX_API_KEY` env.

### Request cancellation

Cancellation is registered per `(owner, request_id)` pair. If the client disconnects (`neurx_net_has_error`), cancellation is triggered automatically. Explicit cancellation via `POST /v1/requests/{id}/cancel` sends a cancel signal to the running inference CUDA ops.

After cancellation, `model->reset()` is called to clear KV state before the next request. If reset fails, the session is quarantined until recovery.

### Session health states

```
INITIALIZING → READY
     ↓              ↓
   FAILED     IN_USE → RESETTING → READY
                 ↓                    ↓
            QUARANTINED → RECOVERING → FAILED
```

The model is loaded on the first request (`ensure_model()`). The session is then marked READY and acquired (IN_USE) for each inference.

---

## 2. WISE Native NeurX Adapter

### File: `adapters/neurx/native_client.js`

**Key design decisions:**

#### Required API key — fail closed
```javascript
const apiKey = process.env.NEURX_API_KEY;
if (!apiKey) throw new Error('NEURX_API_KEY is required for native NeurX inference');
Object.defineProperty(this, '_apiKey', {value: apiKey, enumerable: false});
```

#### Authorization header on every request
```javascript
_headers(bodyLength = null) {
  const h = {'Authorization': `Bearer ${this._apiKey}`};
  // ...
  return h;
}
```

#### X-NeurX-Request-ID propagation
```javascript
const extraHeaders = {'X-NeurX-Request-ID': requestId};
result = await this._request('POST', '/v1/chat/completions', payload, timeoutMs, extraHeaders);
```

#### Backend identity stamped on every response
```javascript
result._neurx_backend_type = 'native-neurx';
result._neurx_request_id = requestId;
result._neurx_latency_ms = latencyMs;
```

#### Full native API surface
- `health(timeoutMs)` → `GET /health`
- `ready(timeoutMs)` → `GET /ready`
- `models(timeoutMs)` → `GET /v1/models`
- `metrics(timeoutMs)` → `GET /metrics`
- `cancel(requestId)` → `POST /v1/requests/{id}/cancel`
- `chatCompletion(messages, options)` → `POST /v1/chat/completions`

#### Credential safety
```javascript
audit({
  event: 'neurx.inference',
  backend: 'native-neurx',
  key_prefix: maskKey(this._apiKey),  // at most 4 visible chars
  // NEURX_API_KEY itself never logged
});
```

#### Native NeurX constraints enforced
```javascript
const payload = {
  model,
  messages,
  temperature: 0,       // native NeurX only supports greedy
  max_tokens: options.max_tokens || 64,
  stream: false,
};
```

---

## 3. Backend Factory

### File: `adapters/neurx/backend.js`

```javascript
const NATIVE = 'native';
const OLLAMA  = 'ollama';

function getClient() {
  const backend = selectedBackend(); // reads NEURX_BACKEND
  if (backend === OLLAMA) {
    const {getClient} = require('./ollama_client');
    return getClient();
  }
  // Default: native — fail closed if not configured
  const {getClient} = require('./native_client');
  return getClient();
}
```

**No fallback:** if `NEURX_BACKEND=native` (the default) and the native client fails to construct (missing key, bad URL), the route handler catches the error and returns HTTP 503 — it does NOT retry with Ollama.

---

## 4. WISE Server Changes

### File: `adapters/http/server.js`

#### Client construction is fail-closed
```javascript
let client;
try { client = neurxClient.getClient(); } catch (err) {
  neurxActive--;
  return res.writeHead(503).end(JSON.stringify({error: err.message, request_id: reqId}));
}
```

#### Backend identity in error responses
```javascript
res.writeHead(502).end(JSON.stringify({
  error: err.message,
  request_id: reqId,
  backend: process.env.NEURX_BACKEND || 'native'
}));
```

#### Backend type in success responses
```javascript
// _neurx_backend_type is already set by the client (native-neurx or ollama-dev)
result._wise_request_id = reqId;
result._wise_tenant = identity.development ? 'dev' : identity.tenant;
```

---

## 5. Ollama Backend (Development Only)

### File: `adapters/neurx/ollama_client.js`

Renamed from `client.js`. Now explicitly labelled:
- Module header: `Ollama development backend — NOT native NeurX inference`
- `BACKEND_TYPE = 'ollama-dev'`
- Every response stamped with `_neurx_backend_type: 'ollama-dev'`
- Must be activated with `NEURX_BACKEND=ollama` (explicit opt-in)

---

## 6. Configuration

### Native NeurX (production)
```
NEURX_BACKEND=native           # (default; can be omitted)
NEURX_BASE_URL=http://127.0.0.1:18973
NEURX_API_KEY=<secret>         # required; never hardcoded
NEURX_MODEL=neurx-qwen3.6-35b-a3b
```

### Ollama (development comparison)
```
NEURX_BACKEND=ollama
NEURX_BASE_URL=http://localhost:11434
NEURX_API_KEY=                 # empty for local Ollama
NEURX_MODEL=neurx-qwen2.5-vl-7b-local:latest
```

---

## 7. Qwen3.6-35B-A3B Integration

### Model status
- **Path:** `/app/shuwen/model/Qwen3.6-35B-A3B/` (75 GB, exists)
- **Hardware:** RTX 4060 Ti, 16 GB VRAM, ~14.3 GB free; 31 GB RAM, ~21 GB available
- **Inference mechanism:** Memory-mapped safetensors from NVMe SSD; active expert weights in VRAM
- **Prior audit:** `neurx/reports/inference_server_v1_audit.md` confirms correct output on this hardware

### To start native inference with Qwen3.6
```bash
export NEURX_API_KEY=<your-secret>
/app/shuwen/neurx/artifact/build/serving_native/neurx_serve \
  --model /app/shuwen/model/Qwen3.6-35B-A3B \
  --served-model-name neurx-qwen3.6-35b-a3b \
  --host 127.0.0.1 --port 18973 \
  --max-concurrency 1 --queue-capacity 4 \
  --queue-timeout-ms 180000
```

First inference request takes ~51 seconds (model load).  
Wait for `GET /ready` to return 200 before sending inference requests.

---

## 8. Remaining Risks

| Risk | Severity | Note |
|------|----------|------|
| Model load time ~51 s | Medium | Add `/ready` probe to WISE health check |
| Context limit 2048 tokens | Medium | Long conversations will be rejected |
| temperature=0 only | Low | No sampling; greedy only |
| max_tokens limit 256 | Low | Configurable via `--queue-timeout-ms` and `max_tokens` arg |
| Session quarantine on error | Medium | Requires process restart to recover from QUARANTINED state |
| QUICK_REFERENCE.txt credential (SECURITY-001) | High | Rotate credential before activating cluster |
