# Phase 2 — Remaining work

1. Obtain an authorized read-only connection to the intended business database; compare the deployed catalog to migrations and document source ownership, completeness, accounting policies and freshness.
2. Extend disposable fixtures and tests for populated cost comparisons, category-specific missing data, zero/negative baselines, currency and overflow; implement trend series and policy-configured anomaly detection.
3. Build an authenticated, cancellation-aware orchestration path that obtains S calculations for the tenant, sends only verified facts to Native NeurX, and atomically persists a structured record with provenance and pending human review. Test revocation, tenant isolation, timeouts and failures.
4. Build the executive dashboard with explicit missing values, periods, provenance and freshness. Avoid embedding credentials.
5. Run an end-to-end test against a separately authorized real Native NeurX instance and disposable tenant data. Record actual model and backend identity, output, decision durability and cross-tenant denial without exposing secrets.
6. Keep human approvals disabled pending real identity provisioning and independent security review. Add cash, aging, budgets, COGS and operating expenses only after authoritative sources and classifications are established.
