# PHASE3_NEXT_MISSION

**Date:** 2026-12-23  
**Status after Phase 3:** Persistent native NeurX inference service operational.

---

## What Was Completed in Phase 3

| Deliverable | Status |
|------------|--------|
| systemd `neurx-serve.service` with EnvironmentFile auth | ✅ Done |
| Protected credential files (`/etc/neurx/neurx.env`, `/etc/wise/wise.env`) | ✅ Done |
| `wise-server.service` systemd unit | ✅ Done |
| Phase 6 `decisions.analyze` route (`/api/v1/neurx/analyze`) | ✅ Done |
| `decisions_client.js` with compact prompt, 300s timeout, explicit AI labelling | ✅ Done |
| Test A (lifecycle), B (auth), C (real inference), D (reliability), E (regression) | ✅ ALL PASS |
| 5 deliverable reports | ✅ Done |

---

## Open Items and Blockers

### Remaining Safety Gaps (from Phase 5 safety report)

| Item | Severity | Description |
|------|----------|-------------|
| Full CUDA allocation ledger | Medium | Logical reference only; full tracking of CUDA allocations, streams, events pending |
| TSan | Medium | System memory mapping issue blocks ThreadSanitizer; not a confirmed code defect |
| Compute Sanitizer | Medium | Tool not installed correctly; install and run |
| 60-minute stability | Low | Not run; model loads once and stays loaded |
| Multi-tenant real-model isolation | Medium | All requests used same `default` owner/tenant in this session |
| Real-model SSE streaming E2E | Medium | Fake-backend protocol confirmed; real-model SSE not yet tested through WISE |

### SECURITY-001

`config/clusters/2node_deployment/QUICK_REFERENCE.txt` contained a plaintext credential (now redacted in this workspace). The cluster credential must be **rotated** before the 2-node distributed cluster (192.168.10.39, 192.168.10.75) is re-activated.

---

## Recommended Next Priorities

### 1. Performance: Flash Attention and GPU Warmup

The current TTFT is 20–60+ seconds due to cold CUDA kernels and large prompt prefill.

Actions:
- Confirm Flash Attention is active (`NEURX_USE_FLASH_ATTENTION` or source inspection)
- Add a startup warm-up request (`max_tokens=1`, short prompt) after model load
- Profile with `nsys`/`ncu` to identify whether prefill is compute- or memory-bound

### 2. Streaming Inference (SSE) Through WISE

The native NeurX gateway supports SSE streaming (`stream=true`). WISE does not yet proxy SSE responses.

Required:
- Add SSE proxy in `handleNeurxInference` when `body.stream === true`
- Stream event-by-event from neurx_serve to WISE client
- Test: real-model SSE through WISE

### 3. Decisions.Analyze Integration With WISE Financial Data

Current `decisions.analyze` takes caller-supplied metrics. Full integration would:
1. Query WISE financial DB for the specified period and tenant
2. Format as a compact structured prompt
3. Return AI analysis alongside the verified DB-sourced figures

The S-language binary handles DB queries via IPC. Bridge: call S binary first, then NeurX.

### 4. 2-Node Distributed Cluster

The cluster configuration exists (`config/clusters/2node_deployment/`):
- Controller: 192.168.10.39 (unreachable in current network)
- Worker: 192.168.10.75

After credential rotation and network restoration:
1. Verify SSH connectivity
2. Deploy `neurx-serve.service` on both nodes
3. Test multi-node inference coordination

### 5. WISE Production Deployment

WISE is currently bound to `127.0.0.1:8080`. For external access:
- Add HTTPS termination (nginx/caddy)
- Configure proper `WISE_API_KEYS_FILE` with real API keys
- Enable WISE tenant routing (`WISE_TENANT_ID` per deployment)
- **Do not expose neurx_serve directly** (loopback only)

---

## Configuration Summary (for operator reference)

### Start/stop neurx_serve
```bash
sudo systemctl start   neurx-serve.service
sudo systemctl stop    neurx-serve.service
sudo systemctl restart neurx-serve.service
sudo systemctl status  neurx-serve.service
sudo journalctl -u neurx-serve --follow
```

### WISE server (manual)
```bash
env $(sudo cat /etc/wise/wise.env | grep -v '^#' | xargs) \
  PORT=8080 WISE_AUTH_MODE=api_key \
  WISE_API_KEYS_FILE=/etc/wise/wise_api_keys.json \
  node /app/shuwen/wise/adapters/http/server.js
```

### Rotate credentials
```bash
# 1. Generate new key
NEW_KEY=$(python3 -c "import secrets; print(secrets.token_urlsafe(32))")

# 2. Write to files
echo "NEURX_API_KEY=$NEW_KEY" | sudo tee /etc/neurx/neurx.env
# Update /etc/wise/wise.env accordingly

# 3. Restart services
sudo systemctl restart neurx-serve.service
# Restart WISE server

# 4. Verify
sudo journalctl -u neurx-serve | tail -5
```
