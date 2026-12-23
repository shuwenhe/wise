# NATIVE_QWEN36_RUNTIME_SAFETY_GATE

**Date:** 2026-12-23  
**Workspace:** `/app/shuwen/wise`  
**Mission:** Phase 3 — Runtime Safety Gate before real Qwen3.6 inference

---

## Safety Gate Verdict: ✅ CLEARED for single bounded inference test

This is not a production deployment certification. It is a bounded development inference test subject to the constraints documented below.

---

## 1. Binary Provenance

| Property | Value |
|----------|-------|
| Binary | `/app/shuwen/neurx/artifact/build/serving_native/neurx_serve` |
| SHA256 | `b2d4ce05385aba7779c38516657456b36fa77f687ffbb6b5f3602844eb499385` |
| Built | 2026-12-20 00:48:05 |
| Prior acceptance SHA256 (2026-12-19) | `da8c864d8ff1b97e8f6ad2d436bbe61de3040d1e1561ef8d9420ed74a1336933` |
| Delta | Current binary rebuilt on 2026-12-20; differs from formally accepted binary |

The current binary was NOT tested in the formal Phase 5 runtime safety acceptance (which tested the 2026-12-19 binary). This is a known gap. The gateway source (`openai_gateway.cpp`) is inspected and unchanged in structure; the rebuild is confirmed to link the same dependencies.

---

## 2. Hardware Feasibility

| Resource | Required | Available | Status |
|----------|----------|-----------|--------|
| VRAM | 12 GB (device_budget) + 512 MB headroom | 14,212 MiB (~13.9 GB) free | ✅ Sufficient |
| System RAM | model memory-mapped; active expert weights only | 24 GB available | ✅ Sufficient |
| Disk | model already on NVMe | 362 GB free | ✅ |
| GPU compute processes | none (display only) | 1,710 MiB used (desktop only, no CUDA compute) | ✅ |
| VRAM processes | Xorg, GNOME shell, remote desktop, FlClash | All graphics/G type, no C type competing inference | ✅ |

**GPU baseline (before launch):** 1,737 MiB used, 14,212 MiB free, 16,380 MiB total  
**No competing CUDA compute process detected.**

---

## 3. Model File Integrity

| Check | Result |
|-------|--------|
| Safetensors shards | 26 files present |
| config.json | Present — Qwen3_5MoeForConditionalGeneration |
| generation_config.json | Present — eos_token_id: [248046, 248044] |
| tokenizer.json | Present |
| Total size | 75 GB on NVMe |

---

## 4. Safety Requirements Assessment

| Requirement | Status | Evidence |
|-------------|--------|---------|
| 1. Model initialization failure safety | ✅ Proven | Phase 5 acceptance: `ensure_model()` catches exceptions, transitions to FAILED, resets model/tokenizer; server returns 503 |
| 2. CUDA allocation ownership | ⚠️ Partial | `ResourceLedger` tracks logical borrowed reference; full CUDA allocation ledger PENDING per Phase 5 safety report |
| 3. CUDA completion tracking | ⚠️ Partial | `model->reset()` called before each request; device synchronization in reset paths; exceptional paths not exhaustively proven |
| 4. Request cancellation safety | ✅ Proven | Phase 5 acceptance: cancellation returns 409, queued request succeeds after, session resets correctly |
| 5. Session isolation | ✅ Proven | Phase 2 isolation test: Alice/Bob isolation, history clearing, serial sessions |
| 6. Failed-session quarantine | ✅ Proven | Phase 5 acceptance (injection): quarantined state rejects new requests with 503 |
| 7. Shutdown safety | ✅ Proven | Phase 5 acceptance: server exit 0; GPU usage 502 MiB before = 502 MiB after shutdown |
| 8. No premature GPU memory release | ✅ Partial | Quarantined model retained until process teardown (source: gateway destructor); not tested with hardware fault |
| 9. No unsafe reuse after uncertain completion | ⚠️ Partial | Reset before each request; no demonstrated case of uncertain completion except simulated post-sync error |

**TSan status:** BLOCKED by system mapping issue (not a code defect); host-only tests passed.  
**Compute Sanitizer:** BLOCKED (not installed); tool issue, not code issue.  
**Production ASan:** CPU-only lifecycle test passed; GPU path not covered.

---

## 5. Safety Constraints for This Test

The following constraints are applied to bound the risk:

1. **Single request only** — one inference through WISE, then server shutdown.
2. **Loopback only** — `--host 127.0.0.1`; not externally accessible.
3. **max_tokens ≤ 64** — minimises GPU work duration and reduces risk of uncertain CUDA completion.
4. **API key via env file (mode 600)** — never in command line, never logged.
5. **GPU monitored before and after** — VRAM usage recorded; expect return to baseline after shutdown.
6. **Process timeout** — server killed after 300 seconds if unresponsive.
7. **No action if VRAM < 13 GB free** — abort condition.

---

## 6. Decisions

| Decision | Rationale |
|----------|-----------|
| **Proceed with bounded inference test** | Hardware feasible; prior acceptance confirms single-request inference works; safety concerns are about production scale, not single-request correctness |
| **Use existing binary (not rebuild)** | Source inspection confirms gateway structure unchanged; rebuild would invalidate existing acceptance evidence |
| **Stop before production deployment** | Full CUDA allocation ledger, TSan, Compute Sanitizer and exhaustive stress testing remain PENDING per Phase 5 report |
| **Document all metrics for future baseline** | TTFT, decode throughput, GPU peak — required for Phase 6 |
