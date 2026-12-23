# WISE Phase 1.0.1 — runtime hardening report

## Scope and environment

Linux x86-64; Node.js v22.22.2; S compiler `/app/shuwen/s/bin/s`, version `dev-e99f7a37c`, source revision `e99f7a37cff5f3ce528a087a730c1fbe4998aa29`. No S compiler repository changes, database, or NeurX integration were made. The S runtime remains the authority for parsing, validation, dispatch and responses. HTTP accepts concurrent clients but sends one request at a time to one S worker.

At start, WISE HEAD was `3b6f99bfacba7f68cd0304d34578c4f34281df25`, and Phase 1.0 files were untracked. During this work HEAD moved externally to `0c8ea91` (`fix:wise`), incorporating existing and some in-progress files. No history was modified by this work. The remaining working tree has modifications and untracked files; `git diff --stat` alone omits the latter. No files were intentionally discarded.

## P0 outcomes

| Requirement | Status | Evidence |
|---|---|---|
| Bounded HTTP queue | PASS | `WISE_MAX_QUEUE` (default 128 waiting; active excluded), saturation returns 429; `tests/queue.test.js` |
| Request size | PASS | `WISE_MAX_BODY_BYTES` (default/max 8192); 413 verified; S independently enforces 8192 bytes |
| Timeout, cancellation and backend termination cleanup | PASS for exercised paths | `tests/timeout.test.js`, `tests/recovery.test.js`, `tests/http.test.js`; active cancellation kills its worker to prevent response mixing; queued cancellation frees its slot; failing worker resolves waiting requests |
| Parser boundary/malformed, escapes, Unicode, numbers, nesting and size | PASS for exercised cases | `tests/parser.test.js` and `tests/runtime.test.js`, including invalid UTF-8 and unterminated EOF; nesting limit 32, maximum line 8192 bytes |
| Reproducible mutation fuzz | PASS for this corpus | `make fuzz`; seed 20261223, 5,000 cases, 4,065 malformed rejected, 157 successful responses checked against Node JSON parser; [raw output](phase1_1/fuzz.json) |

The S parser was inspected and retained: the new suite did not identify a defect requiring a source change. It validates JSON number syntax without converting parameter numbers to machine integers. Protocol field/method spellings must be literal as documented in `IPC_PROTOCOL.md`. Fuzzing is not an exhaustive proof and does not establish behavior for every valid JSON encoding or duplicate unknown member.

## P1 results

**Long-running stability — PASS for this run.** `node scripts/stability.js` ran 10,000 sequential requests in one S process: 10,000/10,000 successful and matching IDs, one instance, zero restarts, exit 0. File descriptors remained at 3 at every 1,000-request sample. RSS in KiB at requests 0/1000/2000/3000/4000/5000/6000/7000/8000/9000/10000 was 4232/5356/10584/13772/19004/23208/27416/31620/7468/8512/12680. Full machine-readable output: [stability.json](phase1_1/stability.json). This finite run does not establish an indefinite memory bound.

**Concurrency — PASS for exercised loads.** `node tests/concurrency.test.js`: 10, 50 and 100 simultaneous HTTP clients each got one successful response with its own ID, no duplicates and one worker instance per batch. The backend itself is serialized. `tests/queue.test.js` separately verifies 429 at queue capacity and later admission.

**Recovery — PASS for exercised cases.** `tests/http.test.js` kills the S child, observes 5xx while unavailable, then verifies a different worker instance and malformed/valid requests after restart. `tests/recovery.test.js` tests active and queued disconnects, repeated worker timeouts, request body rejection and shutdown with a pending request. `tests/timeout.test.js` checks active and queued request completion under a stalled worker. Cleanup of timers and request objects is exercised functionally; exhaustive leak freedom over an indefinite lifetime is not established.

## Reproduction and binary

```
make clean && make test
make fuzz
make stability
sha256sum build/wise-server
```

The clean suite passed runtime, parser, HTTP/restart, timeout, queue, 10/50/100 concurrency and cancellation/recovery tests. Fuzz output: `{"seed":20261223,"cases":5000,"malformed":4065,"accepted":157,"status":"PASS"}`. SHA-256: `a95ad631d175d8046819974f71ca883d5c92ce62ca7b8c01ad55184a2f272731`.

Final diff at report creation: tracked changes in `Makefile`, `adapters/http/server.js`, `docs/ARCHITECTURE.md`, `tests/http.test.js`, `tests/parser.test.js`; untracked `tests/concurrency.test.js`, `tests/recovery.test.js`, this report and `docs/phase1_1/` evidence. `git status --short` is authoritative for subsequent changes.

These results are limited to a local proof of concept. No claim of production readiness, complete parser correctness, or indefinite leak freedom is made.
