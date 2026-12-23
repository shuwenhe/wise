# WISE Phase 1.0 report

## Environment and audit

- OS: Linux 7.0.0-44-generic, x86_64 (Ubuntu 24.04 kernel build).
- WISE starting HEAD: `3b6f99bfacba7f68cd0304d34578c4f34281df25`; starting working tree clean.
- S HEAD: `e99f7a37cff5f3ce528a087a730c1fbe4998aa29`; working tree clean at audit. No S repository changes made.
- Compiler: `/app/shuwen/s/bin/s`, `S compiler dev-e99f7a37c`, source revision `e99f7a37cff5f3ce528a087a730c1fbe4998aa29`. Existing artifacts include `bin/s_compiler`, `bin/s_seed`, and `.bootstrap/native-imports/stage1`, `stage2`, `stage4`.
- S repository's `readme.md` documents `make` bootstrap and `make compiler` development builds, and identifies Linux/amd64 as the verified native target. No compiler build was needed or run here.
- Native strings support length, concatenation, byte indexing and slicing; S source uses intrinsic declarations for native fd I/O, random bytes, and string operations. An isolated S stdin/stdout echo was compiled and executed before WISE changes. It printed `hello` and returned 6 (the number of bytes written).
- The compiler includes native process and syscall intrinsics, but this PoC uses only the documented native intrinsic boundary. S external C integer ABI acceptance is scoped; the S reports do not establish general pointer, aggregate, callback or 64-bit C interoperability. None is assumed here.
- Node v22.22.2, GNU make, gcc, and Python 3 were present. The tests use Node's standard library and real child processes; Python is not a runtime dependency.

## Deliverables

- `src/s/main.s`: S request loop, bounded JSON parser, validation, dispatch, and response.
- `adapters/http/server.js`: serialized HTTP-to-stdio transport.
- `tests/runtime.test.js`, `tests/http.test.js`, `tests/timeout.test.js` and `tests/fixtures/stalled-worker.js`: process, HTTP, and timeout regressions.
- `Makefile`, `.gitignore`, `docs/ARCHITECTURE.md`, `docs/IPC_PROTOCOL.md`, this report. Existing README was preserved.
- Native executable `build/wise-server`, SHA-256 `a95ad631d175d8046819974f71ca883d5c92ce62ca7b8c01ad55184a2f272731` after the clean verification below. Build output is ignored by Git.

## Build and raw results

Command: `make clean && make test`

```text
rm -f build/wise-server
mkdir -p build
/app/shuwen/s/bin/s build src/s/main.s -o build/wise-server
native-codegen=structured-mir-to-ssa-to-amd64
node tests/runtime.test.js
runtime NDJSON: PASS
malformed and size recovery: PASS
invalid UTF-8 rejection: PASS
node tests/http.test.js
HTTP IPC and process failure: PASS
node tests/timeout.test.js
active and queued timeout: PASS
```

`file build/wise-server` returned `ELF 64-bit LSB executable, x86-64, version 1 (SYSV), statically linked, not stripped`. The executable is launched directly by the tests; no compiler, Python, or NeurX is invoked at runtime.

## Acceptance evidence and limitations

| Criterion | Status | Evidence |
|---|---|---|
| S source compiles | PASS | Clean `make test` build |
| Native binary runs independently | PASS | Statically linked ELF, launched directly |
| JSON request/response | PASS | Direct health request and dynamic ID assertions |
| 100 requests, one process | PASS | 100 matching IDs, one instance ID |
| Malformed requests do not crash | PASS for tested cases | Malformed JSON, invalid UTF-8, oversized request, subsequent valid request |
| HTTP uses S process | PASS | HTTP instance ID matches same worker; separate S process yields another instance ID |
| Process failure does not hang | PASS | Kill worker; next HTTP request returns 502 within test timeout |
| HTTP request deadlines | PASS for tested cases | Stalled worker and two requests both terminate within the test deadline |
| Clean rebuild and tests | PASS | Command and output above |
| General JSON validation and operational reliability | NOT ESTABLISHED | Parser has not been fuzzed or independently audited; queue and long-running memory are unbounded/unmeasured. See architecture document. |

Scope is the small POC, not production acceptance. Request deadlines include queue time; a timed-out active worker is terminated and the adapter returns errors to waiting clients. The server is local-only and lacks authentication, queue bounds, supervision and endurance testing. The parser matches literal protocol keys/method and limits nesting. This report records the working tree before any commit: WISE changes are uncommitted; no Git history was modified.
