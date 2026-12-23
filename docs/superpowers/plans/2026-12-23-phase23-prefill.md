# Phase 2.3 Prefill and Evidence Implementation Plan

**Goal:** Measure native long-input behavior and enforce a traceable, bounded evidence contract without changing live GPU safety.

**Architecture:** Exercise the existing idle native service sequentially with fixed one-token output. Record request IDs, server lifecycle events, local tokenizer time and sampled memory. Compact the WISE evidence view while retaining the full E1 fingerprinted package and fail closed when the byte budget is exceeded.

**Constraints:** Preserve worktree changes; no duplicate model, competing GPU process, live-service restart, fabricated business data or silent fallback. A byte cap is not an exact native-token limit.

- [x] Inspect binary, model, service configuration, queue and existing prefill code.
- [ ] Measure repeated 23, 64, 128, 256 and 476-token requests; stop on timeout and verify cancellation.
- [x] Add regression tests for compact, fingerprint-bound E1 provenance, null handling and UTF-8 prompt budget; implement with no truncation.
- [ ] Run the complete disposable and protocol-stub suites and a real-model synthetic integration attempt when the service is idle.
- [ ] Report phase timings honestly, distinguish production blockers and avoid claiming unmeasured GPU optimizations.
