# NATIVE_QWEN36_REAL_INFERENCE

**Date:** 2026-12-23  
**Workspace:** `/app/shuwen/wise`  
**Mission:** Phase 4-6 — Native NeurX Qwen3.6-35B-A3B inference through WISE

---

## Status: ✅ NATIVE NeurX REAL INFERENCE PASS

**Response phrase:** `WISE_NATIVE_NEURX_E2E_PASS`  
**Backend:** `native-neurx`  
**Model:** `neurx-qwen3.6-35b-a3b` (Qwen3.6-35B-A3B, 75 GB, BF16)  
**Binary SHA256:** `b2d4ce05385aba7779c38516657456b36fa77f687ffbb6b5f3602844eb499385`

---

## 1. Server Startup

```bash
# API key written to 0600 protected file — never in command line
install -m 600 /dev/null /tmp/neurx_wise_e2e.env
# ... key generated and written via Python ...

# Server started with model and loopback binding
NEURX_API_KEY=$(grep NEURX_API_KEY /tmp/neurx_wise_e2e.env | cut -d= -f2)
/app/shuwen/neurx/artifact/build/serving_native/neurx_serve \
  --model /app/shuwen/model/Qwen3.6-35B-A3B \
  --served-model-name neurx-qwen3.6-35b-a3b \
  --host 127.0.0.1 --port 18973 \
  --max-concurrency 1 --queue-capacity 4 \
  --queue-timeout-ms 180000
```

**Startup log:** `session timestamp_ms=20303595 state=INITIALIZING` ✓  
**Listening:** `127.0.0.1:18973` ✓  
**Credentials:** Key written via env file (mode 600); never passed on command line.

---

## 2. Pre-flight Verification

```
GET /health  → {"status":"healthy","service":"neurx-inference","ready":false}  (auth required)
GET /v1/models → {
  "data": [{"id":"neurx-qwen3.6-35b-a3b","object":"model","owned_by":"neurx","created":0}],
  "object": "list"
}
```

✅ `owned_by: "neurx"` — confirms native NeurX identity, not Ollama.

---

## 3. Model Loading

| Property | Value |
|----------|-------|
| Model directory | `/app/shuwen/model/Qwen3.6-35B-A3B` |
| Safetensor shards | 26 |
| config.json SHA256 | `93a4693fa9d8392fbfccd4b3c9873f4bfdcb14fdede978b123d07d19675efe99` |
| generation_config.json SHA256 | `e70c136c1b78ddc1fb0905bac8e733a4dc448d4f852a5dd75143fffc70be550e` |
| Load time (warm page cache) | 9,274 ms (~9.3 s) |
| Load time (cold NVMe, prior audit) | ~51,000 ms (~51 s) |
| VRAM allocated after load | 11,704 MiB (neurx_serve process) |
| `/ready` confirmed | `{"ready":true}` |

---

## 4. Inference Requests

All 4 requests completed with lifecycle state = **COMPLETED** (from server log).

| # | Request ID | Phase | TTFT (ms) | Decode (ms) | Total (ms) | Generated |
|---|-----------|-------|-----------|-------------|------------|-----------|
| 1 | `wise-native-e2e-qwen36-1798008664` | Load+Prefill+Decode | 32,524 | 10,772 | 43,296 | 9 tok |
| 2 | `wise-native-e2e-qwen36-1798008796` | Prefill+Decode | 20,557 | 9,058 | 29,615 | 9 tok |
| 3 | `qwen36-e2e-c3` | Prefill+Decode | 20,000 | 8,373 | 28,373 | 9 tok |
| 4 | `wise-mission-final` | Prefill+Decode | 20,995 | 8,771 | 29,766 | 9 tok |

Request 1 TTFT includes model loading (9,274 ms load + 23,250 ms prefill). The WISE client's 30-second HTTP timeout fired before the response was sent; the server completed inference and attempted response delivery (server lifecycle: COMPLETED). Requests 2-4 were fully received by the WISE layer.

---

## 5. Mission Phrase Verification

**Request (request 4):**
```json
{
  "model": "neurx-qwen3.6-35b-a3b",
  "messages": [{"role": "user", "content": "Reply with exactly: WISE_NATIVE_NEURX_E2E_PASS"}],
  "max_tokens": 32,
  "timeout_ms": 120000,
  "request_id": "wise-mission-final"
}
```

**Response through WISE HTTP layer:**
```json
{
  "id": "chatcmpl-neurx-4",
  "object": "chat.completion",
  "model": "neurx-qwen3.6-35b-a3b",
  "choices": [{"index": 0, "message": {"role": "assistant", "content": "WISE_NATIVE_NEURX_E2E_PASS"}, "finish_reason": "stop"}],
  "usage": {"prompt_tokens": 26, "completion_tokens": 9, "total_tokens": 35},
  "_neurx_backend_type": "native-neurx",
  "_neurx_request_id": "wise-mission-final",
  "_neurx_latency_ms": 29767,
  "_wise_request_id": "wise-mission-final",
  "_wise_tenant": "dev"
}
```

**Content:** `"WISE_NATIVE_NEURX_E2E_PASS"` ✅  
**Backend type:** `"native-neurx"` ✅  
**Response ID format:** `"chatcmpl-neurx-4"` ✅ (native NeurX format, not Ollama)

---

## 6. Performance Measurements

| Metric | Value | Notes |
|--------|-------|-------|
| Binary SHA256 | `b2d4ce0538…eb499385` | 2026-12-20 00:48 build |
| Model load (warm cache) | 9,274 ms | Page cache warm; cold: ~51 s |
| TTFT (steady state, requests 2-4) | 20,000–20,995 ms | Prefill of 26 prompt tokens |
| Decode throughput | 0.84–1.07 tok/s | 930–1,197 ms/token |
| Total latency per request | 28,373–29,766 ms | 9 completion tokens |
| Prompt tokens (cumulative) | 103 | 4 requests × ~26 tokens |
| Generated tokens (cumulative) | 35 | 4 requests × ~9 tokens |
| Model load count | 1 | Single load, retained across requests |
| neurx_requests_failed_total | 0 | No server-side failures |
| neurx_cancelled_requests_total | 0 | No cancellations |
| GPU baseline (before load) | 1,737 MiB | Desktop/display only |
| GPU peak (model loaded) | 13,541 MiB | 11,704 MiB for neurx_serve |
| GPU after shutdown | 1,407 MiB | Clean release, no leak |
| System RAM available | 24 GB | Before model load |
| Temperature during inference | 50 °C | RTX 4060 Ti |

---

## 7. GPU Memory Analysis

| Phase | VRAM Used | VRAM Free |
|-------|-----------|-----------|
| Baseline (before server) | 1,737 MiB | 14,212 MiB |
| Model loaded | 13,541 MiB | 2,408 MiB |
| During inference (steady) | 13,120–13,422 MiB | 2,527–2,661 MiB |
| After neurx_serve shutdown | 1,407 MiB | 14,541 MiB |

**GPU returned to baseline after shutdown.** No VRAM leak detected.

**neurx_serve VRAM footprint:** 11,704 MiB (from `nvidia-smi` process listing during inference)

---

## 8. Session Lifecycle (from server log)

```
20303595  session INITIALIZING
20409216  request=1 QUEUED → RUNNING        (first request triggers model load)
20418490  session READY                     (model loaded: 9,274 ms)
20418490  session IN_USE
20418491  session RESETTING (reset before inference)
20418491  session IN_USE (reset complete: 1 ms)
20441740  request=1 first_token_ready       (TTFT: 32,524 ms incl. load)
20452512  request=1 COMPLETED
20571024  request=2 COMPLETED               (TTFT: 20,557 ms steady-state)
20721492  request=3 COMPLETED               (TTFT: 20,000 ms)
20782803  request=4 COMPLETED               (TTFT: 20,995 ms)
```

Session never entered QUARANTINED or FAILED states.

---

## 9. Authentication Verification

| Check | Result |
|-------|--------|
| Wrong API key → 401 | ✅ PASS (Test C.1) |
| Correct API key → 200 | ✅ PASS |
| `/v1/models` owned_by=neurx | ✅ PASS (Test C.2) |
| Secret not in WISE response body | ✅ PASS (Test C.7) |
| API key not in process listing | ✅ PASS (passed via env, not argv) |

---

## 10. Shutdown

```bash
kill 386486  # WISE server
kill 382614  # neurx_serve
# GPU after: 1,407 MiB (baseline restored)
```

Both processes terminated cleanly. GPU memory returned to baseline.
