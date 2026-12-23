# Phase 2.1 — End-to-end acceptance

**PASS (disposable PostgreSQL + native protocol stub):** `make verify` exercises analyst authentication, tenant-bound S calculation, evidence generation, strict model-output validation, decision persistence and cross-tenant denial. Source amounts are synthetic. `node tests/neurx/e2e_native_protocol.test.js` separately tests the native protocol using a fake backend.

**FAIL / BLOCKED (real native inference):** a separate synthetic prompt timed out after 120 seconds. No valid model output or completed real-inference pipeline exists. Cancellation was accepted and a later metrics read showed zero active and queued requests; successful subsequent inference remains unverified.

**BLOCKED (business acceptance):** no authorized business database is configured. Actual source data, real model reasoning, a durable business decision and real cross-tenant acceptance have not been demonstrated together. The definition of done and a production-quality claim are not met.

**PASS:** final `make verify` exit status 0 after the disposable TCP-readiness fix. **PENDING:** independent security review, browser E2E, and new-path cancellation and revocation tests.
