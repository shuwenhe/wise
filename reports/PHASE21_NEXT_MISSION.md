# Phase 2.1 — Next mission

1. Investigate the 120-second inference timeout and delayed native request cleanup after accepted cancellation; do not restart or modify production services without authorization. Verify successful subsequent inference on an authorized isolated environment.
2. Configure an authorized read-only business-data connection and inspect its actual schema, role grants, classifications, completeness and freshness without exposing credentials.
3. Test the complete new pipeline using real native inference with disposable data, then with authorized business data; separately record tenant isolation and provenance.
4. Add new-path cancellation, timeout, queue, authorization revocation, source-size and adversarial model-output tests. Review the whole pipeline and dashboard independently before production.
5. Add dashboard browser/accessibility tests and a tenant-isolated outstanding-decisions listing. Expand strictly grounded model output only with a validation design that preserves source references and avoids unsupported numeric claims.
6. Complete remaining financial boundary tests and keep unavailable accounting categories and human approval explicitly disabled until prerequisites are met.
