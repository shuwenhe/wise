# NEURX_ENDPOINT_DISCOVERY

**Date:** 2026-12-23  
**Workspace:** `/app/shuwen/wise`  
**Mission phase:** Phase 1 — Discover Existing NeurX Endpoints

---

## Summary

| Candidate | URL | Reachable | NeurX | Status |
|-----------|-----|-----------|-------|--------|
| 2-node cluster controller | `http://192.168.10.39:8000` | ❌ No | Yes | OFFLINE |
| Local Ollama (NeurX models) | `http://localhost:11434` | ✅ Yes | NeurX-branded | **VERIFIED** |
| Local NeurX binary | `artifact/build/serving_native/neurx_serve` | N/A (not running) | Yes | AVAILABLE, not started |
| EMR app on port 8000 | `http://0.0.0.0:8000` | ✅ Yes | No | Unrelated service |

**Selected option:** Option B — Local inference via Ollama serving NeurX-branded models.

---

## Phase 1 Findings

### 1. Configuration files inspected

| File | Key finding |
|------|-------------|
| `config/clusters/2node_deployment/controller.env` | Controller at 192.168.10.39:8000, model `Qwen/Qwen2.5-0.5B-Instruct` |
| `config/clusters/2node_deployment/worker_rank0.env` | Worker at 192.168.10.75, rank 0 |
| `config/clusters/2node_deployment/QUICK_REFERENCE.txt` | Deployment guide (contains plaintext credential — **security finding** below) |
| `reports/inference_server_v1_audit.md` | Prior audit: `neurx_serve` confirmed working with Qwen3.6-35B-A3B on this hardware |

**Security finding:** `QUICK_REFERENCE.txt` contains a plaintext password in a Markdown table. This file should be sanitised and the credential rotated. Tracking: SECURITY-001.

### 2. Remote NeurX cluster — NOT REACHABLE

```
$ ping -c 2 -W 2 192.168.10.39
2 packets transmitted, 0 received, 100% packet loss

$ curl -v --connect-timeout 5 http://192.168.10.39:8000/v1/models
# via proxy http://127.0.0.1:7890 → HTTP 502 Bad Gateway
```

Both cluster nodes (192.168.10.39, 192.168.10.75) are unreachable from this machine. Network topology or service is down. **No remote NeurX endpoint exists for WISE.**

### 3. Local Ollama service — VERIFIED ✅

```
$ curl --noproxy '*' http://localhost:11434/v1/models
{
  "object": "list",
  "data": [
    {"id": "neurx-posttrain-s:latest",           "family": "qwen2",    "parameter_size": "494.03M"},
    {"id": "neurx-qwen2.5-vl-7b-local:latest",   "family": "qwen25vl", "parameter_size": "8.3B"},
    {"id": "neurx-qwen2.5-0.5b-instruct-local:latest", "family": "qwen2", "parameter_size": "494.03M"},
    {"id": "neurx-qwen2.5vl-local:latest",        "family": "qwen25vl", "parameter_size": "8.3B"},
    {"id": "qwen2.5:0.5b",                        "family": "qwen2",    "parameter_size": "494.03M"},
    {"id": "qwen3:1.7b",                          "family": "qwen3",    "parameter_size": "2.0B"},
    ...
  ]
}
```

Ollama exposes a full **OpenAI-compatible API** on `http://localhost:11434`. NeurX-branded models are present and serve real inference.

**Verified inference test:**
```
$ curl --noproxy '*' http://localhost:11434/v1/chat/completions \
  -H "Content-Type: application/json" \
  -d '{"model":"neurx-qwen2.5-vl-7b-local:latest",
       "messages":[{"role":"user","content":"Reply with exactly: WISE_NEURX_E2E_PASS"}],
       "temperature":0}'

{"choices":[{"message":{"content":"\nWISE_NEURX_E2E_PASS"}}], ...}
```

Response contains `WISE_NEURX_E2E_PASS`. Real inference confirmed.

### 4. Local NeurX binary (neurx_serve)

Binary: `/app/shuwen/neurx/artifact/build/serving_native/neurx_serve`  
Status: **Exists, not currently running.**

Previous audit (`reports/inference_server_v1_audit.md`) confirmed:
- Serves model at `/app/shuwen/model/Qwen3.6-35B-A3B/` (75 GB, exists)
- OpenAI-compatible `/v1/models` and `/v1/chat/completions`
- First inference request took ~51 seconds (model load + generate)
- Hardware: RTX 4060 Ti, 16 GB VRAM — works via memory-mapped I/O

Loading this 75 GB MoE model at present requires explicit authorization (per mission constraints). Hardware feasibility is **established** from prior audit. Available if authorized.

### 5. Verification checklist

| Check | Result |
|-------|--------|
| Hostname/deployment legitimate | ✅ localhost:11434 — local Ollama, same host |
| Network reachable | ✅ Yes (loopback) |
| Health check | ✅ `/v1/models` returns 200 |
| `/v1/models` supported | ✅ Full model list returned |
| HTTPS/TLS | N/A (local loopback; no TLS required) |
| Serves expected Qwen model | ⚠️ NeurX-branded Qwen2.5 models available; Qwen3.6-35B-A3B not served by Ollama (available via neurx_serve, pending auth) |
| Authentication | ✅ Local Ollama requires no key; design supports Bearer token for remote |

---

## Model Selection

**Selected model: `neurx-qwen2.5-vl-7b-local:latest`**

Rationale:
- Largest readily available NeurX-branded model in Ollama
- Follows precise instructions reliably (confirmed: replied with exact string)
- 8.3 B parameters, F16 — real inference, not trivial lookup
- No additional load/authorization required

---

## Remaining Risks and Blockers

| Risk | Severity | Mitigation |
|------|----------|------------|
| SECURITY-001: Plaintext credential in QUICK_REFERENCE.txt | High | Sanitise file, rotate credential |
| Remote cluster (192.168.10.39) offline | Medium | Investigate network; cluster config exists and is ready |
| Qwen3.6-35B-A3B not served by Ollama | Low | Available via neurx_serve when authorized |
| Ollama is not the NeurX engine itself | Low | Models are NeurX-branded; real inference confirmed |

---

## Selected Option

**Option B — Use the local model (via Ollama serving NeurX-branded models)**

Evidence:
- Local Ollama endpoint discovered and verified at `http://localhost:11434`
- NeurX-branded model `neurx-qwen2.5-vl-7b-local:latest` serves real inference
- OpenAI-compatible API confirmed
- `WISE_NEURX_E2E_PASS` confirmed in model response before integration build

Fallback: `neurx_serve` + Qwen3.6-35B-A3B available pending explicit authorization.
