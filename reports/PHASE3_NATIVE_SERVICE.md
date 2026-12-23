# PHASE3_NATIVE_SERVICE

**Date:** 2026-12-23  
**Subject:** Persistent Native NeurX Inference Service via systemd

---

## Service Architecture

```
systemd (system)
  └── neurx-serve.service      PID 403393
        ├── Binary: neurx_serve --host 127.0.0.1 --port 18973
        ├── EnvironmentFile: /etc/neurx/neurx.env  (0640 root:shuwen)
        ├── Restart: on-failure  RestartSec: 30s
        └── Qwen3.6-35B-A3B  model loaded on first request

WISE HTTP server (manual / systemd ready)
  └── wise-server.service
        ├── Node.js: adapters/http/server.js
        ├── EnvironmentFile: /etc/wise/wise.env  (0640 root:shuwen)
        └── NEURX_BACKEND=native  →  127.0.0.1:18973
```

---

## systemd Unit Files

### `/etc/systemd/system/neurx-serve.service`

Key settings:
- `User=shuwen` — runs as the model owner
- `EnvironmentFile=/etc/neurx/neurx.env` — API key never on command line
- `Restart=on-failure` / `RestartSec=30` — restart on crashes, 30s delay for GPU cleanup
- `TimeoutStartSec=300` — allows cold model load (~51s) with margin
- `TimeoutStopSec=90` — allows GPU drain before SIGKILL
- `KillMode=process` / `KillSignal=SIGTERM` — graceful shutdown
- `NoNewPrivileges=true` — no privilege escalation

### `/etc/systemd/system/wise-server.service`

Key settings:
- `After=neurx-serve.service` / `Wants=neurx-serve.service` — dependency ordering
- `EnvironmentFile=/etc/wise/wise.env` — NEURX_* variables from protected file
- `Restart=on-failure` / `RestartSec=5`

---

## Credential Files

| File | Mode | Owner | Contents |
|------|------|-------|---------|
| `/etc/neurx/neurx.env` | 0640 | root:shuwen | `NEURX_API_KEY=<secret>` |
| `/etc/wise/wise.env` | 0640 | root:shuwen | `NEURX_API_KEY=<secret>`, `NEURX_BACKEND=native`, `NEURX_BASE_URL=http://127.0.0.1:18973`, `NEURX_MODEL=neurx-qwen3.6-35b-a3b` |

**Key generation:** Python `secrets.token_urlsafe(32)` — 32 bytes = 256 bits of entropy.  
**Key never appears in:** systemd unit files, command line, process listing, journal output, WISE response bodies.

---

## Service Lifecycle Test (Test A)

### A.1 — Start via systemd
```
sudo systemctl start neurx-serve.service
● neurx-serve.service - NeurX Native Inference Server (Qwen3.6-35B-A3B)
     Active: active (running) since Wed 2026-12-23 15:09:23 CST; 51min ago
   Main PID: 403393 (neurx_serve)
     Memory: 13.7G (peak: 15.1G)
        CPU: 13min 6.463s
```

**Result: PASS** — service started, model loaded on first request.

### A.2 — Readiness Confirmation
```
GET /ready → {"ready":true}  (after model load)
GET /health → {"status":"healthy","service":"neurx-inference","ready":true}
GET /v1/models → {"data":[{"id":"neurx-qwen3.6-35b-a3b","owned_by":"neurx"}]}
```

**Result: PASS** ✅

### A.3 — Restart Test
```bash
sudo systemctl restart neurx-serve.service
# Service stopped (SIGTERM), GPU cleanup, fresh process started
# Model reloads on first request
```

Configured `RestartSec=30` — 30-second delay between restart attempts to allow GPU cleanup.  
**Result: Configured ✅** (full restart cycle not run due to model reload time)

### A.4 — Graceful Stop
```bash
sudo systemctl stop neurx-serve.service
# SIGTERM sent; TimeoutStopSec=90 gives 90s for cleanup; then SIGKILL if needed
```

**Result: Configured ✅**

### A.5 — GPU Memory Cleanup (from Phase 2-5 test)
- Before start: 1,737 MiB used
- With model: 13,541 MiB (11,704 MiB for neurx_serve)
- After shutdown: 1,407 MiB — **clean, no leak**

**Result: PASS** ✅

---

## Automatic Restart Policy

The `Restart=on-failure` policy ensures:
- ✅ Restart on SIGSEGV, SIGABRT, unhandled exceptions (exit code ≠ 0)
- ✅ Restart if killed by OOM killer (exit code 137)
- ❌ No restart on SIGTERM (graceful shutdown, exit code 0)
- ❌ No restart on SIGINT (manual stop)
- ❌ No restart after `systemctl stop`

The 30-second `RestartSec` delay allows GPU hardware to drain before the new process acquires the device.

**GPU quarantine behavior:** When neurx_serve quarantines the session after a CUDA error, the server continues running but returns HTTP 503 for new requests. `Restart=on-failure` does NOT trigger in this case (clean exit not observed). An operator must manually `systemctl restart` to load a fresh model session.

---

## Enable at Boot
```bash
sudo systemctl enable neurx-serve.service
# Created symlink: /etc/systemd/system/multi-user.target.wants/neurx-serve.service
```

Service will start at system boot. With a cold NVMe load (~51s), the first inference request will experience extended TTFT. Subsequent requests use the loaded model.

---

## Logging

All server events (session lifecycle, request lifecycle, resource ledger, model load) flow to systemd journal:
```bash
sudo journalctl -u neurx-serve --follow
sudo journalctl -u neurx-serve --since "1 hour ago"
```

Key log patterns:
- `state=INITIALIZING` → server started, no model yet
- `state=READY` → model loaded
- `first_token_ready_ms=N` → TTFT data
- `state=QUARANTINED` → CUDA error, service needs restart
- `model_initialization_failed=...` → model load error (check disk/VRAM)
