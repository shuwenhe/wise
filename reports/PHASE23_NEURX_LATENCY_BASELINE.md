# Phase 2.3 — Native NeurX latency baseline

**PENDING overall; PASS for completed samples; FAIL for the bounded long sample.** Measurements used the existing warm service, one request at a time, fixed `max_tokens=1`, with a 120-second per-request timeout. `python3 -u scripts/phase23_native_benchmark.py` reproduces the workload and stops after a failure; `python3 scripts/phase23_collect_timing.py` joins local output to native lifecycle logs. The target counts below were reported by the server for successful samples; the failed 476 target had 464 local text tokens plus an observed 12-token wrapper, but no server usage response.

| Prompt tokens | Repeats | Time to first token (ms) | HTTP total (ms) | Status |
| --- | --- | --- | --- | --- |
| 23 | 2 | 15050, 14476 | 15055, 14481 | PASS |
| 64 | 2 | 25288, 24355 | 25294, 24361 | PASS |
| 128 | 2 | 48670, 47491 | 48676, 47497 | PASS |
| 256 | 2 | 92920, 90639 | 92926, 90646 | PASS |
| 476 target | 1 | no first-token log before timeout | 120101 timeout | FAIL; second repeat NOT RUN to avoid further prolonged shared-service load |

Reported created-to-queue time was 0–1 ms and measured queue wait was 0 ms for these samples. Created-to-queue is not the entire network/authentication admission time. Local `tokenizers` v0.22.2 encoded samples in 0.099–1.374 ms after a 301 ms load, excluding server tokenization and chat wrapping. The one-token runs do not measure multi-token decode throughput. Sampled system-wide peak VRAM ranged 13323–13450 MiB; sampled system memory used (`MemTotal - MemAvailable`) reached 7743744 KiB. Sampling at approximately one second may miss peaks, and GPU memory is not isolated to the server. Cold-start effects, native prompt preparation, native tokenization, standalone prefill time, per-kernel timing and per-process peak RAM were **NOT MEASURED**.

Binary SHA-256: `b2d4ce05385aba7779c38516657456b36fa77f687ffbb6b5f3602844eb499385`; NeurX HEAD `7a2e76551616662fa4bbf2b676426013cae58ca4`; model `config.json` SHA-256 `93a4693fa9d8392fbfccd4b3c9873f4bfdcb14fdede978b123d07d19675efe99`. Model fingerprint covers configuration only, not all 75 GB of weights. Service PID 403393; `/v1/models` identified `neurx-qwen3.6-35b-a3b`. Gateway context 2048, chunk 64, max concurrency 1, queue capacity 32 and queue timeout 180000 ms. GPU RTX 4060 Ti 16380 MiB; host RAM 31 GiB, available 24 GiB; initial GPU snapshot 13406 MiB used and 50% utilization, native process 15.4% CPU averaged over its lifetime. These are snapshots, not proof of no transient contention.

The 476-target cancellation was accepted (HTTP 202) and the server lifecycle recorded cancellation completion 49702 ms later, after which the queue and active count were zero. Raw sample and lifecycle joins: `reports/PHASE23_BENCHMARK_RESULTS.jsonl` and `reports/PHASE23_BENCHMARK_TIMINGS.jsonl`. The second 476-token repetition was not run.
