# Phase 1.2 security audit

Overall: **PENDING**; this is not a production-readiness assessment.

- **PASS**: `node tests/auth.test.js` checks missing/invalid keys, expiry, roles, tenant matching, key rotation and key-file permissions. `make verify` also passes authenticated finance and PostgreSQL RLS checks.
- **PASS**: RPC queue dispatch revalidates against the current protected credential file, expiry, principal, role and configured tenant. The admission identity is frozen, and its digest is held privately in a WeakMap rather than logged. See `tests/auth-queue.test.js`.
- **PASS**: both NeurX routes now revalidate credentials immediately before inference. `node tests/neurx/auth-lifecycle.test.js` uses a deterministic slow-body barrier to check revocation for both routes. **PENDING**: WISE HTTP client-disconnect cancellation. The decision endpoint persists only after reauthorization; human approval remains disabled pending a verified external identity provider.
- **PASS**: native inference error logging no longer emits any credential prefix; covered by `tests/neurx/auth-lifecycle.test.js`. **PENDING**: authentication events are emitted to stderr; decision creation and reads additionally write transactional, service-principal-attributed database audit events. Verified-human attribution remains pending.
- **PASS**: API-key mode is the default; development mode must be explicitly selected with `WISE_AUTH_MODE=development`. Deployment controls preventing an operator from selecting it were not verified.
- **NOT RUN**: adversarial security review and independent penetration testing.

**PASS**: A regression showed that two incomplete request bodies could both pass the initial NeurX concurrency check. The adapter now rechecks synchronously immediately before inference starts; `node tests/neurx/concurrency-limit.test.js` covers both authenticated routes and returns 429 for the second request. Broader connection admission and operational denial-of-service controls remain outside this test.

**PASS**: Decision-table owner roles are rejected by the PostgreSQL worker; decision records and events are tenant-scoped and the app role has no UPDATE/DELETE. **BLOCKED**: Verified human approval until the selected external identity provider is configured. Human status remains pending; no service principal is asserted to be a human.
