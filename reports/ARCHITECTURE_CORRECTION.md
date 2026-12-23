# ARCHITECTURE_CORRECTION

**Date:** 2026-12-23  
**Workspace:** `/app/shuwen/wise`  
**Subject:** Replacing Ollama with native NeurX as the WISE production inference backend

---

## Problem Statement

The previous WISE implementation used Ollama (at `localhost:11434`) as the inference backend because a native NeurX endpoint was not running. The integration worked at the protocol level but was architecturally incorrect:

1. **Ollama is not NeurX.** The models named `neurx-qwen2.5-vl-7b-local:latest` etc. are GGUF-quantised Ollama models. They are NOT the native NeurX inference engine.
2. **Backend identity was absent.** The original `client.js` did not distinguish native NeurX from Ollama in its responses.
3. **No fail-closed for native.** The server would happily route native NeurX configuration to Ollama with no warning.
4. **API differences.** The native NeurX server (`neurx_serve`) requires a mandatory API key, sends `owned_by: neurx`, produces response IDs in `chatcmpl-neurx-N` format, exposes `/health`, `/ready`, `/metrics`, and `/v1/requests/{id}/cancel` — none of which are Ollama concepts.

---

## Native NeurX Server Architecture

Source: `src/serving/native/openai_gateway.cpp`  
Binary: `artifact/build/serving_native/neurx_serve`

### Authentication

The native server **requires** `NEURX_API_KEY` environment variable at startup. Without it, the process exits immediately:

```
NEURX_API_KEY or NEURX_API_KEYS must be configured
```

Authentication uses `CRYPTO_memcmp` for constant-time comparison. All endpoints return 401 on failure.

### Startup

```bash
export NEURX_API_KEY=<secret>
./artifact/build/serving_native/neurx_serve \
  --model /app/shuwen/model/Qwen3.6-35B-A3B \
  --served-model-name neurx-qwen3.6-35b-a3b \
  --host 127.0.0.1 --port 18973 \
  --max-concurrency 1 --queue-capacity 32
```

### API Surface

| Endpoint | Method | Purpose |
|----------|--------|---------|
| `/health` | GET | Liveness (no auth) |
| `/ready` | GET | Readiness after model load (auth required) |
| `/v1/models` | GET | Model list (`owned_by: neurx`) |
| `/metrics` | GET | Prometheus-style metrics (auth required) |
| `/v1/chat/completions` | POST | Inference (non-streaming + SSE) |
| `/v1/requests/{id}/cancel` | POST | Explicit cancellation |

### Model Session Lifecycle

```
INITIALIZING → READY → IN_USE → RESETTING → READY
                           ↓                   ↓
                      (error)             QUARANTINED → RECOVERING → READY
```

Session is reset before each request (via `model->reset()`). After reset the model can serve the next request with fresh KV state. CUDA resources are quarantined if any error occurs during inference or cancellation.

### Constraints

- `temperature`: only 0 (greedy decoding)
- `max_tokens`: 1–256 (configurable)
- Context window: 2048 tokens (prompt + generated)
- `max_concurrency`: only 1 supported
- `top_p`: only 1.0

### Response Identity

Native NeurX response IDs use the format `chatcmpl-neurx-{sequence}`, distinguishing them from Ollama (`chatcmpl-{hex}`) and vLLM.

---

## Architecture Correction

### File Changes

| File | Action | Description |
|------|--------|-------------|
| `adapters/neurx/client.js` | **Renamed → `ollama_client.js`** | Ollama development backend, explicitly labelled |
| `adapters/neurx/native_client.js` | **Created** | Native NeurX client with full API surface |
| `adapters/neurx/backend.js` | **Created** | Backend factory with no silent fallback |
| `adapters/http/server.js` | **Modified** | Uses `backend.js`; adds backend identity and fail-closed |
| `tests/neurx/e2e.test.js` | **Renamed → `e2e_ollama.test.js`** | Clearly labelled as Ollama test |
| `tests/neurx/e2e_native_protocol.test.js` | **Created** | Test B: native NeurX protocol |
| `tests/neurx/e2e_qwen36.test.js` | **Created** | Test C: Qwen3.6-35B-A3B real inference |

### Backend Selection (NEURX_BACKEND env var)

| Value | Backend | Notes |
|-------|---------|-------|
| `native` (default) | NativeNeurXClient | Requires `NEURX_API_KEY`; production |
| `ollama` | OllamaDevClient | Development only; must be explicit |

There is **no silent fallback**. If native backend fails, WISE returns HTTP 502 with backend identity in the error. It does not retry with Ollama.

---

## Key Principle Enforced

> WISE is the enterprise decision application.  
> NeurX is its native AI inference engine.  
> Ollama is not a substitute for NeurX.

Every inference response now includes `_neurx_backend_type` with value `"native-neurx"` or `"ollama-dev"`, making the backend identity explicit and auditable.
