# PHASE3_DEPLOYMENT_AUDIT

**Date:** 2026-12-23  
**Workspace:** `/app/shuwen/wise`, `/app/shuwen/neurx`

---

## 1. Git State

| Repo | HEAD | Branch | Uncommitted |
|------|------|--------|-------------|
| WISE | `35936fcbf9b567ac673633feeafe0c9bd6a046b1` | main | `tests/neurx/e2e_qwen36.test.js` (modified), 3 new reports |
| NeurX | (separate repo) | main | n/a |

---

## 2. Native NeurX Binary

| Property | Value |
|----------|-------|
| Path | `/app/shuwen/neurx/artifact/build/serving_native/neurx_serve` |
| SHA256 | `b2d4ce05385aba7779c38516657456b36fa77f687ffbb6b5f3602844eb499385` |
| Built | 2026-12-20 00:48:05 |
| Prior acceptance SHA (2026-12-19) | `da8c864d…` |
| All shared libs present | ✅ libcublas.so.12, libcrypto.so.3, libicuXXX.so.74, libpng16, libjpeg.so.8 |

---

## 3. Model Directory Integrity

| Property | Value |
|----------|-------|
| Path | `/app/shuwen/model/Qwen3.6-35B-A3B/` |
| config.json SHA256 | `93a4693fa9d8392fbfccd4b3c9873f4bfdcb14fdede978b123d07d19675efe99` |
| generation_config.json SHA256 | `e70c136c1b78ddc1fb0905bac8e733a4dc448d4f852a5dd75143fffc70be550e` |
| Safetensor shards | 26 (all present) |
| Total size | 75 GB on NVMe |
| tokenizer.json | Present |

---

## 4. WISE Native Backend Configuration

| File | Contents (no secrets) |
|------|----------------------|
| `adapters/neurx/backend.js` | Backend factory; `NEURX_BACKEND=native` default; no Ollama fallback |
| `adapters/neurx/native_client.js` | Native NeurX HTTP client; Bearer auth; X-NeurX-Request-ID |
| `adapters/neurx/ollama_client.js` | Ollama dev backend; explicitly labelled `ollama-dev` |
| `adapters/neurx/decisions_client.js` | Phase 6 business intelligence; compact prompt; 300s timeout |
| `adapters/http/server.js` | Routes: `/api/v1/neurx/completions`, `/api/v1/neurx/analyze` |
| `/etc/neurx/neurx.env` | 0640 root:shuwen; NEURX_API_KEY |
| `/etc/wise/wise.env` | 0640 root:shuwen; NEURX_* vars |

---

## 5. WISE Authentication

- Mode: `api_key` (production) or `development` (testing)
- Bearer token: SHA256-hashed keys in `WISE_API_KEYS_FILE` (0600, owner-only)
- Tenant isolation: `identity.tenant === WISE_TENANT_ID` enforced
- `auth.test.js`: PASS (11 assertions)

---

## 6. NeurX Runtime Safety

Refer to `NATIVE_QWEN36_RUNTIME_SAFETY_GATE.md` for full analysis.

| Item | Status |
|------|--------|
| Single-request inference | ✅ PASS (from prior acceptance) |
| Session lifecycle (INITIALIZING→READY→IN_USE→READY) | ✅ VERIFIED in journal |
| GPU cleanup after shutdown | ✅ PASS (prior test: 1737→13541→1407 MiB) |
| Cancellation safety | ✅ PASS (prior acceptance) |
| Session quarantine on error | ✅ PASS (prior acceptance with injection binary) |
| TSan | ⚠️ BLOCKED (system mapping issue, not code defect) |
| Compute Sanitizer | ⚠️ BLOCKED (not installed) |
| Full CUDA allocation ledger | ⚠️ PENDING |

---

## 7. GPU and System State (at audit time)

| Resource | Value |
|----------|-------|
| GPU | NVIDIA RTX 4060 Ti, 16,380 MiB |
| VRAM used (before service) | 1,595 MiB (desktop only) |
| VRAM used (with model) | 13,049–13,541 MiB |
| System RAM available | 24–25 GB |
| Disk free | 362 GB |
| GPU temperature | 46–50 °C |

---

## 8. Prior Services Running at Audit Time

| Port | Service | Relevance |
|------|---------|-----------|
| 8000 | EMR FastAPI app | Unrelated |
| 11434 | Ollama | Development backend only |
| 18973 | (free) | NeurX inference port — ready for service |

**No competing NeurX or CUDA compute process was running at audit time.**
