# Phase 2.2 — Real native inference

**PASS — minimal real inference:** `python3 scripts/phase22_native_probe.py` sent one authenticated request to the existing idle Native NeurX service, model `neurx-qwen3.6-35b-a3b`, prompt `Reply with exactly: WISE_PHASE22_NATIVE_PASS`, `max_tokens=16`, timeout 90 s, request ID `wise-phase22-native-probe`. HTTP 200 returned exactly `WISE_PHASE22_NATIVE_PASS` in 25387 ms; reported usage was 23 prompt and 6 completion tokens. The native lifecycle log showed the same request ID and completed state. The model identity was verified by the response and `/v1/models`.

**FAIL — complete synthetic evidence workflow:** the separate opt-in disposable PostgreSQL test `WISE_PHASE22_REAL_NATIVE=1 WISE_AUTH_MODE=development ./tests/db/worker-disposable.sh` reached the real native service but WISE returned 502 after 120077 ms; no first-token event was logged before timeout and no decision record was created. Native cancellation completed 26995 ms after the cancellation request; later metrics showed zero active and queued requests. The normal disposable suite uses a protocol stub and is reported separately.

**NOT RUN:** successful subsequent real inference after this second timeout; no second GPU workload was launched. The native service was not restarted or reconfigured. Credentials were not printed.

The real-native integration attempt preceded the final addition of optional reasoning instructions and deterministic observations; the final code was verified with disposable data and a protocol stub, not with a second real-model integration run.
