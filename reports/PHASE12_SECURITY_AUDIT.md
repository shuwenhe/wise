# Phase 1.2 security audit

Overall: **PENDING**; this is not a production-readiness assessment.

- **PASS**: `node tests/auth.test.js` checks missing/invalid keys, expiry, roles, tenant matching, key rotation and key-file permissions. `make verify` also passes authenticated finance and PostgreSQL RLS checks.
- **PASS**: RPC queue dispatch revalidates against the current protected credential file, expiry, principal, role and configured tenant. The admission identity is frozen, and its digest is held privately in a WeakMap rather than logged. See `tests/auth-queue.test.js`.
- **PASS**: both NeurX routes now revalidate credentials immediately before inference. `node tests/neurx/auth-lifecycle.test.js` uses a deterministic slow-body barrier to check revocation for both routes. **PENDING**: cancellation and other route lifecycle tests; the decision endpoint does not persist records.
- **PASS**: native inference error logging no longer emits any credential prefix; covered by `tests/neurx/auth-lifecycle.test.js`. **PENDING**: audit events are emitted to stderr and are not a durable, actor-correlated decision audit.
- **PASS**: API-key mode is the default; development mode must be explicitly selected with `WISE_AUTH_MODE=development`. Deployment controls preventing an operator from selecting it were not verified.
- **NOT RUN**: adversarial security review and independent penetration testing.
