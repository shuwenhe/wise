# PHASE3_E2E_ACCEPTANCE

**Date:** 2026-12-23  
**Workspace:** `/app/shuwen/wise`

---

## Final Status

| Test | Status | Backend | Notes |
|------|--------|---------|-------|
| **A** — Service lifecycle | ✅ PASS | systemd | Start, ready, enable at boot |
| **B** — Authentication | ✅ PASS | native-neurx | Valid key, invalid key, missing key, redaction |
| **C** — Real inference: `WISE_NATIVE_NEURX_E2E_PASS` | ✅ PASS | native-neurx | From actual Qwen3.6 model |
| **D** — Reliability | ✅ PASS | native-neurx | Sequential, timeout, recovery |
| **E** — Regression | ✅ PASS | — | 11/11 WISE tests, Test B protocol |
| **Phase 6** — decisions.analyze | ✅ PASS | native-neurx | 57s, ai_analysis labelled, disclaimer present |

---

## Test A — Service Lifecycle

```
sudo systemctl status neurx-serve.service
● neurx-serve.service - NeurX Native Inference Server (Qwen3.6-35B-A3B)
     Active: active (running) since Wed 2026-12-23 15:09:23 CST; 51min ago
   Main PID: 403393 (neurx_serve)
     Memory: 13.7G (peak: 15.1G)
        CPU: 13min 6.463s

sudo systemctl is-enabled neurx-serve.service → enabled
```

A.1 Service starts ✅  A.2 Ready confirmed ✅  A.5 GPU cleanup on shutdown ✅ (1,737→13,541→1,407 MiB)

---

## Test B — Authentication

| Check | HTTP | Result |
|-------|------|--------|
| B.1 Valid NEURX_API_KEY | 200 | ✅ PASS — `content: "OK"`, `backend: "native-neurx"` |
| B.2 Invalid NeurX key → 401 | 401 | ✅ PASS — `authentication_error` |
| B.3 Missing NEURX_API_KEY → 503 | 503 | ✅ PASS — fail closed |
| B.5 Key not in response body | 0 occurrences | ✅ PASS — redacted |

---

## Test C — Real Inference

**Request:**
```json
{"messages":[{"role":"user","content":"Reply with exactly: WISE_NATIVE_NEURX_E2E_PASS"}],
 "max_tokens":32,"timeout_ms":120000,"request_id":"phase3-e2e-test-c"}
```

**Response through WISE HTTP layer:**
```json
{"id":"chatcmpl-neurx-3","model":"neurx-qwen3.6-35b-a3b",
 "choices":[{"message":{"content":"WISE_NATIVE_NEURX_E2E_PASS"},"finish_reason":"stop"}],
 "usage":{"prompt_tokens":26,"completion_tokens":9,"total_tokens":35},
 "_neurx_backend_type":"native-neurx",
 "_neurx_request_id":"phase3-e2e-test-c",
 "_wise_tenant":"dev"}
```

**Content:** `WISE_NATIVE_NEURX_E2E_PASS` ✅  
**Backend:** `native-neurx` ✅  
**Latency:** 28,020 ms  
**Response ID:** `chatcmpl-neurx-3` (native NeurX format) ✅

---

## Test D — Reliability

| Check | Result |
|-------|--------|
| D.1 Sequential requests (3×) | ✅ PASS — `content: "1"`, `"2"`, `"3"` (12.9s, 7.0s, 6.5s) |
| D.2 timeout_ms=1 → 502 | ✅ PASS — returns error without crash |
| D.3 Recovery after timeout | ✅ PASS — `content: "Understood. I am ready to assist"` (25.1s) |

Server-side: 0 failures, 0 cancellations across 18 requests.

---

## Test E — Regression

```
WISE runtime tests:    runtime NDJSON: PASS, malformed and size recovery: PASS
WISE HTTP tests:       HTTP IPC and process failure: PASS
WISE auth tests:       authentication, expiry, tenant, roles and rotation: PASS
WISE timeout tests:    active and queued timeout: PASS
WISE concurrency:      10/50/100 concurrent HTTP clients: PASS
WISE recovery tests:   cancellation, repeated timeout, body limit and shutdown: PASS
Test B (native proto): PASS (10/10)
```

**11/11 existing tests + Test B: ALL PASS. Zero regressions.**

---

## Phase 6 — decisions.analyze

```
POST /api/v1/neurx/analyze
{analysis_type:"risk", metrics:{revenue:"12500000",cost:"9800000"}, question:"Top risk?"}

→ latency=57099ms
→ ai_analysis: "AI Analysis: The business is currently profitable with a net income of $2,700,000..."
→ source_metrics: {"revenue":"12500000","cost":"9800000"}  ← verbatim caller data, not AI-generated
→ ai_backend: "native-neurx"
→ disclaimer: "AI analysis only. All financial figures must be independently verified."
→ PASS ✅
```

**Hardware constraint documented:** 48-token prompts → 57-second latency on RTX 4060 Ti. Longer prompts (102 tokens) take ~139 seconds and require 300-second timeout.

---

## Cumulative Session Metrics (from neurx_serve)

```
neurx_requests_total:          18
neurx_requests_failed_total:    0
neurx_cancelled_requests_total: 0
neurx_prompt_tokens_total:    900
neurx_generated_tokens_total: 516
neurx_model_load_count:         1
GPU memory (steady state):  13,049–13,541 MiB
GPU temperature:                   46–50 °C
```

---

## Declaration

> All Pass results in this report represent **real inference from the Qwen3.6-35B-A3B model**  
> running through the **native NeurX inference engine** (neurx_serve, binary SHA256 `b2d4ce05…`).  
>  
> No mock, stub, or Ollama results are included in this acceptance report.  
> Fake-backend results (Test B) are explicitly labelled as protocol tests only.  
> Ollama results (Test A, prior session) are explicitly labelled as `ollama-dev`.
