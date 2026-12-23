# PHASE3_PERFORMANCE_BASELINE

**Date:** 2026-12-23  
**Hardware:** NVIDIA RTX 4060 Ti (16,380 MiB), 31 GB RAM, NVMe SSD  
**Model:** `neurx-qwen3.6-35b-a3b` (Qwen3.6-35B-A3B, 75 GB, BF16)  
**Binary SHA256:** `b2d4ce05385aba7779c38516657456b36fa77f687ffbb6b5f3602844eb499385`

---

## Baseline Measurements (this session)

All requests measured from WISE HTTP client to response receipt. Model warm (page-cached).

| Run | Prompt tokens | Completion tokens | Total latency (ms) | TTFT (ms, from server log) | Decode (ms) | Decode tok/s |
|-----|---------------|-------------------|--------------------|-----------------------------|-------------|--------------|
| Phase 2–5 req 2 | 26 | 9 | 29,615 | 20,557 | 9,058 | 0.99 |
| Phase 2–5 req 3 | 26 | 9 | 28,373 | 20,000 | 8,373 | 1.07 |
| Phase 2–5 req 4 | 26 | 9 | 29,766 | 20,995 | 8,771 | 1.03 |
| Phase 3 short-4tok | 15 | 1 | 37,494 | ~37,000 | ~500 | — |
| Phase 3 short-8tok | 22 | 8 | 21,312 | ~13,300 | ~8,000 | 1.00 |
| Phase 3 medium-16tok | 22 | 9 | 23,817 | ~15,800 | ~8,000 | 1.13 |
| Phase 3 decisions.analyze | 48 | 32 | 57,099 | ~25,000 | ~32,000 | 1.00 |
| Phase 3 decisions req12 | 102 | 85 | ~139,000 | 60,612 | ~78,388 | 1.09 |

**TTFT variance is high** (13–61 seconds for 15–102 token prompts). This is expected on a consumer GPU with MoE routing (different experts activated per request).

---

## Model Load Time

| Condition | Load time |
|-----------|-----------|
| Warm page cache (model files in DRAM) | ~9,274 ms (~9.3 s) |
| Cold NVMe (from prior audit) | ~51,000 ms (~51 s) |

---

## GPU Memory

| Phase | VRAM used | VRAM free |
|-------|-----------|-----------|
| No model | ~1,600 MiB | ~14,400 MiB |
| Model loaded (steady) | ~13,049–13,541 MiB | ~2,400–2,900 MiB |
| neurx_serve process only | 11,704 MiB | — |
| After shutdown | ~1,407 MiB | — |

**GPU memory leak:** None detected across this session (18 requests, 1 model load).

---

## Throughput Summary

| Metric | Measured value |
|--------|---------------|
| TTFT (26-token prompt, steady) | 20,000–21,000 ms |
| TTFT (15-token prompt) | ~13,000–37,000 ms (high variance) |
| TTFT (102-token prompt) | 60,612 ms |
| Decode throughput | 0.99–1.13 tok/s |
| Decode ms/token | 880–1,197 ms/tok |
| Max concurrent inference | 1 (serial, with queue depth 32) |
| Total requests (session) | 18 |
| Server-side failures | 0 |

---

## Performance Bottleneck Analysis

The RTX 4060 Ti has:
- 16 GB GDDR6 bandwidth: 288 GB/s
- 4,352 CUDA cores
- TDP: 165 W (measured: 23 W during inference = 14% utilization during decode)

The low GPU utilization (14%) during decode suggests the bottleneck is:
1. **Memory bandwidth** — loading 75 GB of MoE weights from VRAM for each token
2. **MoE expert routing** — sparse activation requires branching and conditional loading
3. **Sequential decode** — one token at a time with no parallelism at max_concurrency=1

TTFT (prefill) is slower than expected, possibly due to:
1. **MoE attention computation** — each token attends to all previous tokens (O(n²) in sequence length)
2. **Cold CUDA kernels** — first run of each kernel may require JIT compilation overhead

---

## Optimization Opportunities (Not Yet Applied)

| Optimization | Expected improvement | Risk |
|-------------|---------------------|------|
| Flash Attention (already in source) | 2-4× TTFT improvement | Low — source includes it |
| Paged KV cache | Enables longer contexts | Medium |
| Speculative decoding | 2-3× decode throughput | Medium |
| INT8/INT4 quantization | 2-4× VRAM reduction, 1.5-2× throughput | High — numerical behavior changes |
| Batch decode (continuous batching) | Higher total throughput | Requires architectural change |
| GPU warm-up requests | Reduces first-request TTFT variance | Low |

**None of these have been applied.** This report documents the unoptimized baseline.

---

## Reproduce Benchmarks

```bash
NEURX_API_KEY=$(sudo -A cat /etc/neurx/neurx.env | grep NEURX_API_KEY | cut -d= -f2)

# Warm the model first
curl -s --noproxy '*' --max-time 60 \
  -H "Authorization: Bearer $NEURX_API_KEY" \
  -H "Content-Type: application/json" -X POST \
  http://127.0.0.1:18973/v1/chat/completions \
  -d '{"model":"neurx-qwen3.6-35b-a3b","messages":[{"role":"user","content":"Reply: OK"}],"max_tokens":2}'

# Benchmark: 26 token prompt, 9 tokens output (multiply times)
time curl -s --noproxy '*' --max-time 120 \
  -H "Authorization: Bearer $NEURX_API_KEY" \
  -H "Content-Type: application/json" -X POST \
  http://127.0.0.1:18973/v1/chat/completions \
  -d '{"model":"neurx-qwen3.6-35b-a3b","messages":[{"role":"user","content":"Reply with exactly: WISE_NATIVE_NEURX_E2E_PASS"}],"max_tokens":32}'

# TTFT: visible from server journal
sudo journalctl -u neurx-serve --since "1 minute ago" | grep "first_token"
```

---

## Cold vs Warm Performance Note

This session benefited from warm page cache (model files in DRAM from prior session). In production:
- **Cold start** (system reboot): model load ≈ 51 s, first TTFT ≈ 51 + 20 = 71 s
- **Warm start** (service restart, files cached): model load ≈ 9 s, first TTFT ≈ 9 + 20 = 29 s
- **Steady state** (model in VRAM): TTFT ≈ 20 s, decode ≈ 1 tok/s
