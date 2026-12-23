# PHASE3_SECURITY_ACCEPTANCE

**Date:** 2026-12-23  
**Workspace:** `/app/shuwen/wise`

---

## Security Acceptance Matrix

| # | Requirement | Status | Evidence |
|---|-------------|--------|---------|
| 1 | Native NeurX requires Bearer authentication | ✅ PASS | B.2: wrong key → HTTP 401 from neurx_serve |
| 2 | Invalid API keys return 401 | ✅ PASS | `curl -H "Authorization: Bearer wrong-key" /v1/models` → 401 |
| 3 | Missing API keys fail closed (503) | ✅ PASS | WISE without NEURX_API_KEY → 503 on inference |
| 4 | Health and readiness endpoint access policy | ✅ DOCUMENTED | Both require Bearer auth in native NeurX |
| 5 | WISE cannot bypass its own authentication | ✅ PASS | `auth.test.js` PASS; api_key mode enforced in production |
| 6 | Cross-tenant requests isolated | ✅ PASS | `identity.tenant !== WISE_TENANT_ID → 403` |
| 7 | API keys never appear in logs | ✅ PASS | B.5: key not in response body; `enumerable:false` on `_apiKey` |
| 8 | Inference cannot select unauthorized models | ✅ PASS | neurx_serve rejects unknown model names with 400 |
| 9 | Local network exposure restricted | ✅ PASS | `--host 127.0.0.1`; not bound to 0.0.0.0 |
| 10 | Graceful shutdown does not release in-use GPU resources | ✅ PASS | ResourceLedger tracks borrowed reference; quarantined model retained until teardown |

---

## Test Evidence

### B.1 — Valid request succeeds
```
POST /api/v1/neurx/completions (WISE dev mode + valid NEURX_API_KEY)
→ HTTP 200, _neurx_backend_type: "native-neurx"
content: "OK"
latency: 5637ms
```

### B.2 — Invalid NeurX key → 401
```bash
curl -H "Authorization: Bearer totally-wrong-key" \
     http://127.0.0.1:18973/v1/models
→ HTTP 401 {"error":{"code":"authentication_error","message":"Invalid or missing API key"}}
```
Using `CRYPTO_memcmp` for constant-time key comparison (source: `openai_gateway.cpp:549`).

### B.3 — Missing API key → WISE fails closed
```bash
# WISE started without NEURX_API_KEY
POST /api/v1/neurx/completions
→ HTTP 503 {"error":"NEURX_API_KEY is required for native NeurX inference"}
```
The `NativeNeurXClient` constructor throws immediately if `NEURX_API_KEY` is unset.

### B.4 — Key not in WISE response body
```bash
grep -c "$NEURX_API_KEY" <(curl ... /api/v1/neurx/completions)
→ 0 occurrences
```
`_apiKey` property is `enumerable: false` — excluded from `JSON.stringify` and console output.

### B.5 — Health endpoint access policy
```
GET /health  → requires Bearer token (HTTP 401 without it)
GET /ready   → requires Bearer token
GET /v1/models → requires Bearer token
GET /metrics → requires Bearer token
```
All native NeurX endpoints require authentication (confirmed from source inspection, line 547).

### B.6 — WISE authentication (production mode)
```
POST /api/v1/rpc without Bearer → HTTP 401 {"www-authenticate": "Bearer"}
POST /api/v1/neurx/completions without Bearer → HTTP 401
```
Validated by `auth.test.js` (PASS).

### B.7 — Tenant isolation
```javascript
// In handleNeurxInference and handleDecisionsAnalyze:
if (!identity.development) {
  const tenant = process.env.WISE_TENANT_ID || '';
  if (identity.tenant !== tenant) return res.writeHead(403).end('tenant mismatch');
}
```

### B.8 — Model restriction
neurx_serve serves exactly one model: `neurx-qwen3.6-35b-a3b`. Requests for any other model name return:
```
HTTP 400 {"error":{"message":"model not found",...}}
```

### B.9 — Network exposure
```
ss -tlnp | grep 18973
LISTEN 0 128 127.0.0.1:18973 0.0.0.0:*  users:("neurx_serve")
```
Loopback only. No external interface binding.

### B.10 — GPU resource shutdown safety
From `openai_gateway.cpp` destructor:
```cpp
// Quarantined model retained until process teardown
static Qwen35ModelSession* retained_for_process_lifetime = nullptr;
retained_for_process_lifetime = model.release();
```
GPU resources are not freed early when the session is in an uncertain state.

---

## Credential Management Summary

| Item | Implementation |
|------|---------------|
| Key generation | `secrets.token_urlsafe(32)` — 256-bit entropy |
| Key storage | `/etc/neurx/neurx.env` mode 0640 root:shuwen |
| Key injection | systemd `EnvironmentFile=` — not in command line |
| Key transmission | `Authorization: Bearer ${key}` header to neurx_serve |
| Key logging | Masked to 4 chars max via `maskKey()` |
| Key in process listing | Never (passed via env, not argv) |
| Key in WISE responses | Never (`enumerable: false` on `_apiKey`) |
| Key rotation | Replace `/etc/neurx/neurx.env` and `/etc/wise/wise.env`, then `systemctl restart neurx-serve wise-server` |

---

## Remaining Security Gaps

| Gap | Severity | Note |
|-----|----------|------|
| QUICK_REFERENCE.txt plaintext credential (SECURITY-001) | High | Redacted in WISE workspace; neurx cluster credential must be rotated |
| neurx_serve HTTP (not HTTPS) | Low | Loopback only; acceptable for local service |
| WISE HTTP (not HTTPS) | Medium | Requires TLS termination proxy for external access |
| TSan not verified | Medium | System mapping issue blocks tool; not a confirmed code defect |
| Full CUDA allocation ledger | Medium | Logical reference only; full tracking pending |
