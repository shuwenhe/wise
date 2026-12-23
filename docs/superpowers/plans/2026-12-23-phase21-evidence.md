# Phase 2.1 Evidence Pipeline Implementation Plan

**Goal:** Connect tenant-scoped S calculations to native reasoning, validation and persistent decision records while preserving missing data.

**Architecture:** Reuse the authenticated serialized S queue and trusted PostgreSQL worker. Construct provenance from S output, prohibit caller-supplied metrics, require native backend, validate model output conservatively, persist before responding. Report unavailable real data separately from synthetic tests.

**Tech stack:** S, Node.js, PostgreSQL, native NeurX.

**Constraints:** Preserve uncommitted changes, tenant isolation and disabled human approvals; do not modify production services or fabricate business data.

- [ ] Add disposable regression fixtures for missing category, populated costs, reversals, period and tenant boundaries; verify S calculations.
- [ ] Implement a fail-closed evidence pipeline with authenticated queueing, cancellation, source references, model output validation and durable records; test failure and isolation.
- [ ] Add a read-only dashboard only where the verified API and trustworthy data are available.
- [ ] Run isolated regressions, native protocol and actual native inference where available; document all eight requested reports and exact blockers.
